const router = require('express').Router({ mergeParams: true });
const { registerValidation, loginValidation } = require('../middleware/authValidation');
const { register, login, logout } = require('../controllers/authController');
const authOriginGuard = require('../middleware/authOriginGuard');

router.post('/register', authOriginGuard, registerValidation, register);
router.post('/login', authOriginGuard, loginValidation, login);
router.post('/logout', authOriginGuard, logout);

module.exports = router;
