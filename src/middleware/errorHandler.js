function errorHandler(err, req, res, next) {
  // Mongoose duplicate key (e.g. username / email already taken)
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({ success: false, message: `${field} already exists` });
  }
  if (err && err.name === 'ValidationError') {
    const errors = Object.values(err.errors || {}).map((e) => e.message);
    return res.status(400).json({ success: false, message: 'Validation failed', errors });
  }
  const status = err.statusCode || err.status || 500;
  // eslint-disable-next-line no-console
  console.error(err);
  return res.status(status).json({
    success: false,
    message: err.message || 'Internal server error',
  });
}

function notFound(req, res) {
  return res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

module.exports = { errorHandler, notFound };
