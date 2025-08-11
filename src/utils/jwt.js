const jwt = require('jsonwebtoken');

const signToken = (payload, expiresIn = '7d') =>
  jwt.sign(payload, process.env.JWT_SECRET || 'dev_secret', { expiresIn });

const verifyToken = (token) =>
  jwt.verify(token, process.env.JWT_SECRET || 'dev_secret');

module.exports = { signToken, verifyToken };
