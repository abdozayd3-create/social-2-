const mongoose = require('mongoose');

async function connectDB(uri) {
  const mongoUri = uri || process.env.MONGODB_URI || 'mongodb://localhost:27017/social-app';
  await mongoose.connect(mongoUri);
  return mongoose.connection;
}

module.exports = { connectDB };
