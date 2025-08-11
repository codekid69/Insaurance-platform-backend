// controllers/auth.controller.js
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { signToken } = require('../utils/jwt');

const normalizeEmail = (e) => String(e || '').trim().toLowerCase();

function validateRegister({ name, email, password, role, orgName }) {
  const errors = [];
  if (!name || !String(name).trim()) errors.push('Name is required');
  const r = String(role || '').trim();
  if (!['company', 'provider', 'admin'].includes(r)) errors.push('Invalid role');

  const pw = String(password || '');
  if (pw.length < 8) errors.push('Password must be at least 8 characters');

  const em = normalizeEmail(email);
  if (!em) errors.push('Email is required');

  // Require orgName for company/provider (helps KYC later)
  if (['company', 'provider'].includes(r) && !String(orgName || '').trim()) {
    errors.push('orgName is required for companies and providers');
  }

  // Optional: block public admin signups unless explicitly allowed
  if (r === 'admin' && process.env.ALLOW_ADMIN_SIGNUP !== 'true') {
    errors.push('Admin signup is disabled');
  }

  return errors;
}

exports.register = async (req, res) => {
  try {
    const { name, email, password, role, orgName } = req.body;

    const errors = validateRegister({ name, email, password, role, orgName });
    if (errors.length) return res.status(400).json({ message: errors.join(', ') });

    const em = normalizeEmail(email);
    const exists = await User.findOne({ email: em }).lean();
    if (exists) return res.status(409).json({ message: 'Email already in use' });

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({
      name: String(name).trim(),
      email: em,
      passwordHash,
      role,
      orgName: orgName ? String(orgName).trim() : undefined
    });

    const token = signToken({ id: user._id, role: user.role });

    return res.status(201).json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        orgName: user.orgName,
        kycStatus: user.kycStatus,
        kycResubmitCount: user.kycResubmitCount
      }
    });
  } catch (e) {
    console.error('Register error:', e);
    return res.status(500).json({ message: 'Register failed' });
  }
};

exports.login = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const { password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email });
    if (!user) return res.status(401).json({ message: 'Invalid credentials' });

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) return res.status(401).json({ message: 'Invalid credentials' });

    const token = signToken({ id: user._id, role: user.role });

    return res.json({
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        orgName: user.orgName,
        kycStatus: user.kycStatus,
        kycResubmitCount: user.kycResubmitCount
      }
    });
  } catch (e) {
    console.error('Login error:', e);
    return res.status(500).json({ message: 'Login failed' });
  }
};
