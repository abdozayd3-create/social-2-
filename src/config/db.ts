import mongoose from 'mongoose';

export async function connectDB(uri?: string): Promise<typeof mongoose.connection> {
  const mongoUri = uri ?? process.env.MONGODB_URI ?? 'mongodb://localhost:27017/social-app';
  await mongoose.connect(mongoUri);
  return mongoose.connection;
}
