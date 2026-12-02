const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { accessSecret } = require('../utils/tokens');

// Check the access token and attach the logged-in user to the request.
async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) {
      return res.status(401).json({ success: false, message: 'Access token is required' });
    }
    const decoded = jwt.verify(token, accessSecret());
    if (decoded.type !== 'access') {
      return res.status(401).json({ success: false, message: 'Invalid token type' });
    }
    const user = await User.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found' });
    }
    req.user = user;
    return next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Access token expired — use /api/auth/refresh' });
    }
    return res.status(401).json({ success: false, message: 'Invalid access token' });
  }
}

module.exports = { protect };
