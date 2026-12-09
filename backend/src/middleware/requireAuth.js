/**
 * Require an authenticated application session.
 * The session is established by the Deriv OAuth callback in routes/auth.js.
 */
export default function requireAuth(req, res, next) {
  if (!req.session?.userId) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required'
    });
  }

  return next();
}
