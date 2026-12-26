import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models';
import { signToken, requireAuth, AuthRequest } from '../middleware/auth';

const router = Router();

router.post('/signup', async (req, res) => {
  try {
    const { email, password, name } = req.body || {};
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'email, password, and name are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    // Role is always 'fan' on public signup (never trust client-sent role)
    const user = await User.create({
      email: normalizedEmail,
      passwordHash,
      name: String(name).trim(),
      role: 'fan',
    });

    const payload = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      role: user.role,
    };
    const token = signToken(payload);
    return res.status(201).json({ token, user: payload });
  } catch (err) {
    console.error('Signup error:', err);
    return res.status(500).json({ error: 'Signup failed' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const ok = await bcrypt.compare(String(password), user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const payload = {
      id: String(user._id),
      email: user.email,
      name: user.name,
      role: user.role,
    };
    const token = signToken(payload);
    return res.json({ token, user: payload });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  return res.json({ user: req.user });
});

export default router;
