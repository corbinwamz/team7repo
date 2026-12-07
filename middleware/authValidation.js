const { body } = require('express-validator');

const usernameRules = body('username')
  .isString()
  .withMessage('Username is required')
  .trim()
  .isLength({ min: 3, max: 30 })
  .withMessage('Username must be between 3 and 30 characters')
  .matches(/^[A-Za-z0-9_]+$/)
  .withMessage('Username may contain letters, numbers, and underscores only');

const loginUsernameRules = body('username')
  .isString()
  .withMessage('Username is required')
  .trim()
  .notEmpty()
  .withMessage('Username is required')
  .isLength({ max: 254 })
  .withMessage('Username is too long');

const passwordRules = body('password')
  .isString()
  .withMessage('Password is required')
  .bail()
  .isLength({ min: 8, max: 72 })
  .withMessage('Password must be between 8 and 72 characters')
  .bail()
  // bcrypt truncates after 72 UTF-8 bytes, which may be fewer than 72 characters.
  .custom((value) => Buffer.byteLength(value, 'utf8') <= 72)
  .withMessage('Password is too long; use fewer characters');

const registerValidation = [
  body('name')
    .isString()
    .withMessage('Name is required')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('Name must be between 1 and 100 characters'),
  usernameRules,
  body('contactInfo')
    .isString()
    .withMessage('Contact information is required')
    .trim()
    .isLength({ min: 3, max: 255 })
    .withMessage('Contact information must be between 3 and 255 characters'),
  passwordRules,
];

const loginValidation = [
  loginUsernameRules,
  body('password').isString().withMessage('Password is required'),
];

module.exports = {
  registerValidation,
  loginValidation,
};
