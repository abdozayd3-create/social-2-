process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'test-access-secret';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret';
process.env.CLIENT_URL = 'http://localhost:3000';

import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import app from '../src/app';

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

interface Session {
  accessToken: string;
  user: { id: string };
}

interface PostJSON {
  id: string;
  author: { username: string };
  content: string;
  commentsCount: number;
}

async function registerAndLogin({ name, username, email, password }: NewUser): Promise<Session> {
  const reg = await request(app).post('/api/auth/register').send({ name, username, email, password });
  expect(reg.status).toBe(201);
  const ver = await request(app).post('/api/auth/verify-email').send({ token: reg.body.data.verificationToken });
  expect(ver.status).toBe(200);
  const loginRes = await request(app).post('/api/auth/login').send({ email, password });
  expect(loginRes.status).toBe(200);
  return { accessToken: loginRes.body.data.accessToken, user: loginRes.body.data.user };
}

async function createPost(token: string, content: string, extra: Record<string, unknown> = {}): Promise<PostJSON> {
  const res = await request(app)
    .post('/api/posts')
    .set('Authorization', `Bearer ${token}`)
    .send({ content, ...extra });
  expect(res.status).toBe(201);
  return res.body.data.post as PostJSON;
}

let ahmed: Session;
let sara: Session;

beforeAll(async () => {
  ahmed = await registerAndLogin({ name: 'Ahmed', username: 'ahmed2', email: 'ahmed2@test.com', password: 'Password123' });
  sara = await registerAndLogin({ name: 'Sara', username: 'sara2', email: 'sara2@test.com', password: 'Password123' });
});

describe('Posts CRUD', () => {
  test('401 without token; 400 with empty content', async () => {
    expect((await request(app).post('/api/posts').send({ content: 'hi' })).status).toBe(401);
    expect((await request(app).get('/api/posts')).status).toBe(401);
    const bad = await request(app)
      .post('/api/posts')
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ content: '   ' });
    expect(bad.status).toBe(400);
  });

  test('create -> get my posts -> get single post', async () => {
    const post = await createPost(ahmed.accessToken, 'My first post');
    expect(post.author.username).toBe('ahmed2');
    expect(post.commentsCount).toBe(0);

    const mine = await request(app).get('/api/posts').set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.posts.some((p: { id: string }) => p.id === post.id)).toBe(true);
    expect(mine.body.data.total).toBeGreaterThanOrEqual(1);

    // Sara has no posts of her own yet, and Ahmed's post must not appear in HER list.
    const saras = await request(app).get('/api/posts').set('Authorization', `Bearer ${sara.accessToken}`);
    expect(saras.body.data.posts.some((p: { id: string }) => p.id === post.id)).toBe(false);

    // A public post is readable by another authenticated user.
    const one = await request(app).get(`/api/posts/${post.id}`).set('Authorization', `Bearer ${sara.accessToken}`);
    expect(one.status).toBe(200);
    expect(one.body.data.post.content).toBe('My first post');

    // Missing post -> 404; malformed id -> 404.
    expect(
      (
        await request(app)
          .get('/api/posts/64b64c2f4f4f4f4f4f4f4f4f')
          .set('Authorization', `Bearer ${ahmed.accessToken}`)
      ).status,
    ).toBe(404);
    expect(
      (await request(app).get('/api/posts/not-an-id').set('Authorization', `Bearer ${ahmed.accessToken}`)).status,
    ).toBe(400);
  });

  test('update: owner only; delete: owner only, then 404', async () => {
    const post = await createPost(ahmed.accessToken, 'To be edited');

    const forbidden = await request(app)
      .patch(`/api/posts/${post.id}`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'hacked' });
    expect(forbidden.status).toBe(403);

    const ok = await request(app)
      .patch(`/api/posts/${post.id}`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ content: 'Edited by owner' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.post.content).toBe('Edited by owner');

    const delForbidden = await request(app)
      .delete(`/api/posts/${post.id}`)
      .set('Authorization', `Bearer ${sara.accessToken}`);
    expect(delForbidden.status).toBe(403);

    const del = await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(del.status).toBe(200);
    expect((await request(app).get(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`)).status).toBe(
      404,
    );
    // Deleting again -> 404.
    expect(
      (await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`)).status,
    ).toBe(404);
  });

  test('PUT update works as well as PATCH', async () => {
    const post = await createPost(ahmed.accessToken, 'PUT me');
    const res = await request(app)
      .put(`/api/posts/${post.id}`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ content: 'PUT updated' });
    expect(res.status).toBe(200);
    expect(res.body.data.post.content).toBe('PUT updated');
    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
  });
});

describe('Comments CRUD', () => {
  test('create comment -> list post comments -> get single comment', async () => {
    const post = await createPost(ahmed.accessToken, 'Post for comments');

    const c1 = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'Nice post!' });
    expect(c1.status).toBe(201);
    expect(c1.body.data.comment.author.username).toBe('sara2');

    const c2 = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ content: 'Thanks!' });
    expect(c2.status).toBe(201);

    // commentsCount on the post is maintained.
    const refreshed = await request(app).get(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(refreshed.body.data.post.commentsCount).toBe(2);

    const list = await request(app)
      .get(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data.total).toBe(2);
    expect(list.body.data.comments[0].content).toBe('Nice post!'); // oldest first

    const one = await request(app)
      .get(`/api/comments/${c1.body.data.comment.id}`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(one.status).toBe(200);
    expect(one.body.data.comment.content).toBe('Nice post!');

    // Comment on a missing post -> 404; empty content -> 400; no token -> 401.
    expect(
      (
        await request(app)
          .post('/api/posts/64b64c2f4f4f4f4f4f4f4f4f/comments')
          .set('Authorization', `Bearer ${sara.accessToken}`)
          .send({ content: 'x' })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/posts/${post.id}/comments`)
          .set('Authorization', `Bearer ${sara.accessToken}`)
          .send({ content: '' })
      ).status,
    ).toBe(400);
    expect((await request(app).post(`/api/posts/${post.id}/comments`).send({ content: 'x' })).status).toBe(401);

    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
  });

  test('update comment: only the comment owner (post owner alone cannot)', async () => {
    const post = await createPost(ahmed.accessToken, 'Post to test comment update');
    const comment = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'original' });
    const id = comment.body.data.comment.id as string;

    // Ahmed owns the POST but not the comment -> cannot update it.
    const byPostOwner = await request(app)
      .patch(`/api/comments/${id}`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ content: 'changed by post owner' });
    expect(byPostOwner.status).toBe(403);

    const ok = await request(app)
      .patch(`/api/comments/${id}`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'edited by me' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.comment.content).toBe('edited by me');

    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
  });

  test('delete comment: comment owner OR post owner; a stranger cannot', async () => {
    const post = await createPost(ahmed.accessToken, 'Post to test comment delete');

    // 1) Sara deletes her own comment.
    const own = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'delete me myself' });
    const delOwn = await request(app)
      .delete(`/api/comments/${own.body.data.comment.id}`)
      .set('Authorization', `Bearer ${sara.accessToken}`);
    expect(delOwn.status).toBe(200);
    expect(
      (await request(app).get(`/api/comments/${own.body.data.comment.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`))
        .status,
    ).toBe(404);

    // 2) Ahmed (post owner) deletes Sara's comment.
    const others = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'delete me, post owner' });
    const delByPostOwner = await request(app)
      .delete(`/api/comments/${others.body.data.comment.id}`)
      .set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(delByPostOwner.status).toBe(200);

    // 3) A third user (neither owner) cannot delete.
    const third = await registerAndLogin({
      name: 'Omar',
      username: 'omar2',
      email: 'omar2@test.com',
      password: 'Password123',
    });
    const target = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'protected comment' });
    const delByStranger = await request(app)
      .delete(`/api/comments/${target.body.data.comment.id}`)
      .set('Authorization', `Bearer ${third.accessToken}`);
    expect(delByStranger.status).toBe(403);

    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
  });

  test('deleting a post deletes its comments (cascade)', async () => {
    const post = await createPost(ahmed.accessToken, 'Post to cascade');
    const comment = await request(app)
      .post(`/api/posts/${post.id}/comments`)
      .set('Authorization', `Bearer ${sara.accessToken}`)
      .send({ content: 'will disappear with the post' });
    const commentId = comment.body.data.comment.id as string;
    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
    expect(
      (await request(app).get(`/api/comments/${commentId}`).set('Authorization', `Bearer ${ahmed.accessToken}`)).status,
    ).toBe(404);
  });

  test('private profile: a stranger cannot read the post or its comments', async () => {
    const post = await createPost(ahmed.accessToken, 'Private post');
    await request(app)
      .patch('/api/users/me/settings/privacy')
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ isPrivate: true });

    expect(
      (await request(app).get(`/api/posts/${post.id}`).set('Authorization', `Bearer ${sara.accessToken}`)).status,
    ).toBe(403);
    expect(
      (await request(app).get(`/api/posts/${post.id}/comments`).set('Authorization', `Bearer ${sara.accessToken}`))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/posts/${post.id}/comments`)
          .set('Authorization', `Bearer ${sara.accessToken}`)
          .send({ content: 'hi' })
      ).status,
    ).toBe(403);

    // Owner still can.
    expect(
      (await request(app).get(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`)).status,
    ).toBe(200);

    await request(app)
      .patch('/api/users/me/settings/privacy')
      .set('Authorization', `Bearer ${ahmed.accessToken}`)
      .send({ isPrivate: false });
    await request(app).delete(`/api/posts/${post.id}`).set('Authorization', `Bearer ${ahmed.accessToken}`);
  });
});
