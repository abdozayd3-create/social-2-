process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-1234567890abcdef';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-1234567890abcdef';
process.env.CLIENT_URL = 'http://localhost:3000';

import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import app from '../src/app';
import { User } from '../src/models/User';

let mongod: MongoMemoryServer | undefined;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
});

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

interface NewUser {
  name: string;
  username: string;
  email: string;
  password: string;
}

async function registerAndVerify({ name, username, email, password }: NewUser): Promise<{
  user: { id: string };
  token: string;
  code: string;
}> {
  const reg = await request(app).post('/api/auth/register').send({ name, username, email, password });
  expect(reg.status).toBe(201);
  const token = reg.body.data.verificationToken as string;
  const code = reg.body.data.verificationCode as string;
  expect(token).toBeTruthy();
  const ver = await request(app).post('/api/auth/verify-email').send({ token });
  expect(ver.status).toBe(200);
  expect(ver.body.data.user.isEmailVerified).toBe(true);
  return { user: ver.body.data.user, token, code };
}

async function login(
  email: string,
  password: string,
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: { id: string; email?: string; passwordHash?: string };
}> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  expect(res.status).toBe(200);
  return { accessToken: res.body.data.accessToken, refreshToken: res.body.data.refreshToken, user: res.body.data.user };
}

describe('Auth — register / verify / login', () => {
  test('validation: missing password -> 400', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'A', username: 'a1', email: 'a@test.com' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  test('register -> verify (token) -> login, duplicate -> 409, unverified -> 403', async () => {
    // Unverified user cannot log in
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Unverified',
      username: 'unverified1',
      email: 'unverified@test.com',
      password: 'Password123',
    });
    expect(reg.status).toBe(201);
    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'unverified@test.com', password: 'Password123' });
    expect(blocked.status).toBe(403);
    expect(blocked.body.message).toMatch(/verify/i);

    // Wrong password -> 401
    const wrong = await request(app)
      .post('/api/auth/login')
      .send({ email: 'unverified@test.com', password: 'WrongPass123' });
    expect(wrong.status).toBe(401);

    // Verify with the code path (email + code) for this user
    const ver = await request(app)
      .post('/api/auth/verify-email')
      .send({ email: 'unverified@test.com', code: reg.body.data.verificationCode });
    expect(ver.status).toBe(200);

    const ok = await login('unverified@test.com', 'Password123');
    expect(ok.accessToken).toBeTruthy();
    expect(ok.refreshToken).toBeTruthy();
    expect(ok.user.passwordHash).toBeUndefined();
    expect(ok.user.email).toBe('unverified@test.com');

    // Duplicate email -> 409
    const dup = await request(app).post('/api/auth/register').send({
      name: 'Dup',
      username: 'othername',
      email: 'unverified@test.com',
      password: 'Password123',
    });
    expect(dup.status).toBe(409);
  });

  test('refresh rotates and reusing old token fails; logout revokes', async () => {
    const { user } = await registerAndVerify({
      name: 'Refresher',
      username: 'refresher',
      email: 'refresh@test.com',
      password: 'Password123',
    });
    const s1 = await login('refresh@test.com', 'Password123');

    const r1 = await request(app).post('/api/auth/refresh').send({ refreshToken: s1.refreshToken });
    expect(r1.status).toBe(200);
    expect(r1.body.data.accessToken).toBeTruthy();
    expect(r1.body.data.refreshToken).not.toBe(s1.refreshToken);

    // Reuse of the old (rotated) refresh token must fail
    const reuse = await request(app).post('/api/auth/refresh').send({ refreshToken: s1.refreshToken });
    expect(reuse.status).toBe(401);

    // Logout with the new token, then refresh must fail
    const out = await request(app).post('/api/auth/logout').send({ refreshToken: r1.body.data.refreshToken });
    expect(out.status).toBe(200);
    const afterLogout = await request(app)
      .post('/api/auth/refresh')
      .send({ refreshToken: r1.body.data.refreshToken });
    expect(afterLogout.status).toBe(401);

    // logout-all: two sessions, both revoked
    const a = await login('refresh@test.com', 'Password123');
    const b = await login('refresh@test.com', 'Password123');
    const all = await request(app)
      .post('/api/auth/logout-all')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .send({});
    expect(all.status).toBe(200);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: a.refreshToken })).status).toBe(401);
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: b.refreshToken })).status).toBe(401);
    expect(user.id).toBeTruthy();
  });

  test('forgot-password OTP -> reset-password -> login with new password, old tokens revoked', async () => {
    await registerAndVerify({
      name: 'Resetter',
      username: 'resetter',
      email: 'reset@test.com',
      password: 'Password123',
    });
    const s = await login('reset@test.com', 'Password123');

    const forgot = await request(app).post('/api/auth/forgot-password').send({ email: 'reset@test.com' });
    expect(forgot.status).toBe(200);
    // Generic message, no enumeration
    expect(forgot.body.message).toMatch(/If an account exists/i);
    const otp = forgot.body.data.resetOtp as string;
    expect(otp).toMatch(/^\d{6}$/);

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'reset@test.com', otp, newPassword: 'NewPassword123' });
    expect(reset.status).toBe(200);

    // Old refresh token revoked after reset
    expect((await request(app).post('/api/auth/refresh').send({ refreshToken: s.refreshToken })).status).toBe(401);

    // Old password fails, new password works
    expect((await request(app).post('/api/auth/login').send({ email: 'reset@test.com', password: 'Password123' })).status).toBe(
      401,
    );
    const ok = await login('reset@test.com', 'NewPassword123');
    expect(ok.accessToken).toBeTruthy();

    // Reset via secure link token also works
    const forgot2 = await request(app).post('/api/auth/forgot-password').send({ email: 'reset@test.com' });
    const linkToken = forgot2.body.data.resetToken as string;
    const reset2 = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: linkToken, newPassword: 'AnotherPass123' });
    expect(reset2.status).toBe(200);
    await login('reset@test.com', 'AnotherPass123');

    // Unknown email still returns generic success (no enumeration)
    const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@test.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toMatch(/If an account exists/i);
  });

  test('google url without config -> 501 with clear message', async () => {
    const res = await request(app).get('/api/auth/google/url');
    expect(res.status).toBe(501);
    expect(res.body.message).toMatch(/GOOGLE_CLIENT_ID/i);
    const cb = await request(app).post('/api/auth/google/callback').send({ code: 'x' });
    expect(cb.status).toBe(501);
  });
});

describe('Users — profile, privacy, follow, search, suggestions', () => {
  test('GET /me requires auth; PATCH /me updates profile', async () => {
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    const { user } = await registerAndVerify({
      name: 'Me User',
      username: 'meuser',
      email: 'me@test.com',
      password: 'Password123',
    });
    const s = await login('me@test.com', 'Password123');
    const me = await request(app).get('/api/users/me').set('Authorization', `Bearer ${s.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('me@test.com');

    const upd = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${s.accessToken}`)
      .send({ bio: 'Hello world', website: 'https://example.com' });
    expect(upd.status).toBe(200);
    expect(upd.body.data.user.bio).toBe('Hello world');
    expect(user.id).toBeTruthy();
  });

  test('public follow/unfollow is immediate and idempotent; counts update', async () => {
    const alice = await registerAndVerify({
      name: 'Alice',
      username: 'alice_pub',
      email: 'alice@test.com',
      password: 'Password123',
    });
    const bob = await registerAndVerify({
      name: 'Bob',
      username: 'bob_pub',
      email: 'bob@test.com',
      password: 'Password123',
    });
    const sAlice = await login('alice@test.com', 'Password123');

    // Cannot follow self
    expect(
      (
        await request(app)
          .post(`/api/users/${alice.user.id}/follow`)
          .set('Authorization', `Bearer ${sAlice.accessToken}`)
      ).status,
    ).toBe(400);

    const f1 = await request(app)
      .post(`/api/users/${bob.user.id}/follow`)
      .set('Authorization', `Bearer ${sAlice.accessToken}`);
    expect(f1.status).toBe(201);
    expect(f1.body.data.status).toBe('accepted');

    // Idempotent second follow
    const f2 = await request(app)
      .post(`/api/users/${bob.user.id}/follow`)
      .set('Authorization', `Bearer ${sAlice.accessToken}`);
    expect(f2.status).toBe(200);
    expect(f2.body.data.status).toBe('accepted');

    const bobAfter = await User.findById(bob.user.id);
    expect(bobAfter!.followersCount).toBe(1);
    const aliceAfter = await User.findById(alice.user.id);
    expect(aliceAfter!.followingCount).toBe(1);

    // Followers / following lists
    const followers = await request(app)
      .get(`/api/users/${bob.user.id}/followers`)
      .set('Authorization', `Bearer ${sAlice.accessToken}`);
    expect(followers.status).toBe(200);
    expect(followers.body.data.total).toBe(1);

    // Unfollow
    const un = await request(app)
      .delete(`/api/users/${bob.user.id}/follow`)
      .set('Authorization', `Bearer ${sAlice.accessToken}`);
    expect(un.status).toBe(200);
    expect((await User.findById(bob.user.id))!.followersCount).toBe(0);
  });

  test('private profile: follow is pending, stranger sees limited profile, accept unlocks it', async () => {
    const priv = await registerAndVerify({
      name: 'Private',
      username: 'priv_user',
      email: 'priv@test.com',
      password: 'Password123',
    });
    const stranger = await registerAndVerify({
      name: 'Stranger',
      username: 'stranger1',
      email: 'stranger@test.com',
      password: 'Password123',
    });
    const sPriv = await login('priv@test.com', 'Password123');
    const sStranger = await login('stranger@test.com', 'Password123');

    // Make account private
    const p = await request(app)
      .patch('/api/users/me/settings/privacy')
      .set('Authorization', `Bearer ${sPriv.accessToken}`)
      .send({ isPrivate: true });
    expect(p.status).toBe(200);
    expect(p.body.data.settings.isPrivate).toBe(true);

    const settings = await request(app)
      .get('/api/users/me/settings')
      .set('Authorization', `Bearer ${sPriv.accessToken}`);
    expect(settings.body.data.settings.isPrivate).toBe(true);

    // Stranger sees only limited profile
    const limited = await request(app)
      .get(`/api/users/${priv.user.id}`)
      .set('Authorization', `Bearer ${sStranger.accessToken}`);
    expect(limited.status).toBe(403);
    expect(limited.body.data.user.isLimited).toBe(true);
    expect(limited.body.data.user.bio).toBeUndefined();

    // Follow request is pending
    const f = await request(app)
      .post(`/api/users/${priv.user.id}/follow`)
      .set('Authorization', `Bearer ${sStranger.accessToken}`);
    expect(f.status).toBe(201);
    expect(f.body.data.status).toBe('pending');

    // Still limited while pending
    expect(
      (await request(app).get(`/api/users/${priv.user.id}`).set('Authorization', `Bearer ${sStranger.accessToken}`))
        .status,
    ).toBe(403);

    // Owner-only follow-requests
    expect(
      (
        await request(app)
          .get(`/api/users/${priv.user.id}/follow-requests`)
          .set('Authorization', `Bearer ${sStranger.accessToken}`)
      ).status,
    ).toBe(403);
    const reqs = await request(app)
      .get(`/api/users/${priv.user.id}/follow-requests`)
      .set('Authorization', `Bearer ${sPriv.accessToken}`);
    expect(reqs.status).toBe(200);
    expect(reqs.body.data.total).toBe(1);

    // Accept
    const acc = await request(app)
      .post(`/api/users/${stranger.user.id}/follow/accept`)
      .set('Authorization', `Bearer ${sPriv.accessToken}`);
    expect(acc.status).toBe(200);
    expect(acc.body.data.status).toBe('accepted');

    // Now stranger sees full profile
    const full = await request(app)
      .get(`/api/users/${priv.user.id}`)
      .set('Authorization', `Bearer ${sStranger.accessToken}`);
    expect(full.status).toBe(200);
    expect(full.body.data.user.followersCount).toBe(1);

    // Reject path: another stranger requests, owner rejects
    const s2 = await registerAndVerify({
      name: 'Second',
      username: 'second1',
      email: 'second@test.com',
      password: 'Password123',
    });
    const s2login = await login('second@test.com', 'Password123');
    await request(app)
      .post(`/api/users/${priv.user.id}/follow`)
      .set('Authorization', `Bearer ${s2login.accessToken}`);
    const rej = await request(app)
      .post(`/api/users/${s2.user.id}/follow/reject`)
      .set('Authorization', `Bearer ${sPriv.accessToken}`);
    expect(rej.status).toBe(200);
    expect(
      (await request(app).get(`/api/users/${priv.user.id}`).set('Authorization', `Bearer ${s2login.accessToken}`))
        .status,
    ).toBe(403);
  });

  test('search finds verified users, hides private users from strangers; suggestions exclude followed/self', async () => {
    await registerAndVerify({
      name: 'Searchable Sam',
      username: 'sam_search',
      email: 'sam@test.com',
      password: 'Password123',
    });
    const seeker = await registerAndVerify({
      name: 'Seeker',
      username: 'seeker1',
      email: 'seeker@test.com',
      password: 'Password123',
    });
    const sSeeker = await login('seeker@test.com', 'Password123');

    const res = await request(app)
      .get('/api/users/search?q=sam')
      .set('Authorization', `Bearer ${sSeeker.accessToken}`);
    expect(res.status).toBe(200);
    expect(res.body.data.users.some((u: { username: string }) => u.username === 'sam_search')).toBe(true);
    expect(res.body.data.users[0].email).toBeUndefined();

    // Private user 'priv_user' from earlier test should NOT appear for a stranger
    const privSearch = await request(app)
      .get('/api/users/search?q=priv_user')
      .set('Authorization', `Bearer ${sSeeker.accessToken}`);
    expect(privSearch.status).toBe(200);
    expect(privSearch.body.data.users.some((u: { username: string }) => u.username === 'priv_user')).toBe(false);

    const sugg = await request(app).get('/api/users/suggestions').set('Authorization', `Bearer ${sSeeker.accessToken}`);
    expect(sugg.status).toBe(200);
    expect(sugg.body.data.users.some((u: { username: string }) => u.username === 'sam_search')).toBe(true);
    expect(sugg.body.data.users.some((u: { username: string }) => u.username === 'seeker1')).toBe(false);
    // Private user 'priv_user' from earlier test must NOT appear in suggestions either
    expect(sugg.body.data.users.some((u: { username: string }) => u.username === 'priv_user')).toBe(false);
    expect(sugg.body.data.users.length).toBeLessThanOrEqual(10);
  });
});
