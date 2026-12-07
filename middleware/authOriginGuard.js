function authOriginGuard(req, res, next) {
  const origin = req.get('Origin');
  let allowed = req.get('Sec-Fetch-Site') !== 'cross-site';

  if (origin !== undefined) {
    try {
      const source = new URL(origin);
      const target = new URL(`${req.protocol}://${req.get('Host')}`);
      allowed =
        allowed &&
        ['http:', 'https:'].includes(source.protocol) &&
        !source.username &&
        !source.password &&
        source.pathname === '/' &&
        !source.search &&
        !source.hash &&
        source.origin === target.origin;
    } catch {
      allowed = false;
    }
  }

  if (!allowed) {
    return res
      .status(403)
      .json({ error: 'Cross-site authentication request is not allowed' });
  }
  return next();
}

module.exports = authOriginGuard;
