# Social Media App

A small backend project built with Express and MongoDB. It has user authentication, posts and comments.

## Setup

1. Install the packages:

   ```bash
   npm install
   ```

2. Make a `.env` file from the example:

   ```bash
   cp .env.example .env
   ```

3. Add the database URL and the JWT secrets to `.env`.
4. Start MongoDB, then run:

   ```bash
   npm run dev
   ```

The server runs on port 5000 by default. The health route is `http://localhost:5000/health`.

## Posts

All post routes need an access token. Add it to the request header like this:

```text
Authorization: Bearer YOUR_ACCESS_TOKEN
```

The routes are:

| Method | URL | Description |
| --- | --- | --- |
| POST | `/api/posts` | Create a post |
| GET | `/api/posts` | Get my posts |
| GET | `/api/posts/:id` | Get one post |
| PATCH | `/api/posts/:id` | Update a post |
| DELETE | `/api/posts/:id` | Delete a post |

A post can only be updated or deleted by its owner. There is also a route to get posts for a user: `GET /api/posts/user/:userId`.

## Comments

| Method | URL | Description |
| --- | --- | --- |
| POST | `/api/posts/:postId/comments` | Add a comment to a post |
| GET | `/api/posts/:postId/comments` | Get comments for a post |
| POST | `/api/comments` | Add a comment using `postId` in the body |
| GET | `/api/comments/:id` | Get one comment |
| PATCH | `/api/comments/:id` | Update a comment |
| DELETE | `/api/comments/:id` | Delete a comment |

Only the comment owner can update a comment. The comment owner or the owner of the post can delete it.

## Run tests

```bash
npm test
```
