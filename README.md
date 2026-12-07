# Social Media Application

Backend project built with **TypeScript, Node.js, Express, and MongoDB**.

The project includes authentication, user features, posts, and comments. The main part of this assignment is the Posts and Comments CRUD operations.

## Requirements

- Node.js
- MongoDB (local or MongoDB Atlas)

## Setup

1. Install the packages:

   ```bash
   npm install
   ```

2. Create a `.env` file based on `.env.example`:

   ```bash
   cp .env.example .env
   ```

3. Set the MongoDB connection string and JWT secrets in `.env`.

4. Start MongoDB. If you use Docker, run:

   ```bash
   docker compose up -d
   ```

5. Build and start the project:

   ```bash
   npm run build
   npm start
   ```

The server runs on `http://localhost:5000` by default.

For development, use:

```bash
npm run dev
```

To check that the server is running, open `http://localhost:5000/health`.

## Posts API

All post routes require a valid access token in the `Authorization` header:

```text
Authorization: Bearer <accessToken>
```

Base path: `/api/posts`

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/posts` | Create a post |
| GET | `/api/posts` | Get posts created by the logged-in user |
| GET | `/api/posts/:id` | Get one post by ID |
| PATCH | `/api/posts/:id` | Update a post (owner only) |
| DELETE | `/api/posts/:id` | Delete a post (owner only) |

A post contains `content` and can also contain `imageUrl`.

## Comments API

All comment routes require a valid access token.

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/posts/:postId/comments` | Add a comment to a post |
| GET | `/api/posts/:postId/comments` | Get comments for a post |
| POST | `/api/comments` | Add a comment using `postId` in the request body |
| GET | `/api/comments/:id` | Get one comment by ID |
| PATCH | `/api/comments/:id` | Update a comment (comment owner only) |
| DELETE | `/api/comments/:id` | Delete a comment (comment owner or post owner) |

Example request body for creating a comment:

```json
{
  "content": "Nice post!"
}
```

When using `POST /api/comments`, include the post ID as well:

```json
{
  "postId": "POST_ID",
  "content": "Nice post!"
}
```

## Authentication

Register and log in using the routes under `/api/auth`. After logging in, use the access token for the protected posts, comments, and user routes.

The `.env.example` file contains the environment variables used by the project. Email and Google sign-in settings are optional unless you want to use those features.

## Tests

Run the test suite with:

```bash
npm test
```

## Postman

The file `social-app.postman_collection.json` can be imported into Postman to test the API routes.

## Project structure

```text
src/
  config/        Database connection
  controllers/   Request handlers
  middleware/    Authentication and error handling
  models/        Mongoose models
  routes/        API routes
  types/         TypeScript types
  utils/         Helper functions
  app.ts
  server.ts
tests/           API tests
```

## Notes

- Posts and comments are linked to their users and posts in MongoDB.
- Only the owner of a post can update or delete it.
- A comment can be updated only by its owner.
- A comment can be deleted by its owner or by the owner of the post.
- Do not upload your real `.env` file to GitHub.
