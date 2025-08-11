const { verifyToken } = require('../utils/jwt');
const User = require('../models/User');

async function protect(req, res, next) {
  try {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'No token' });

    const decoded = verifyToken(token);
    const user = await User.findById(decoded.id).lean();
    if (!user) return res.status(401).json({ message: 'Invalid token' });

    req.user = {
      _id: user._id,               
      id: String(user._id),
      role: user.role,
      name: user.name,
      email: user.email,
      orgName: user.orgName,
      kycStatus: user.kycStatus,
      kycResubmitCount: user.kycResubmitCount ?? 0,
    };

    next();
  } catch {
    return res.status(401).json({ message: 'Unauthorized' });
  }
}

const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'Forbidden' });
  }
  next();
};

const requireKycVerified = (req, res, next) => {
  if (req.user.role !== 'provider') return res.status(403).json({ message: 'Providers only' });
  if (req.user.kycStatus !== 'verified') return res.status(403).json({ message: 'KYC not verified' });
  next();
};

module.exports = { protect, authorize, requireKycVerified };
