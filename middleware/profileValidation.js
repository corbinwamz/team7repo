const { body } = require('express-validator');

const profileValidation = [
  ...Object.entries({ biography: 1000, major: 100, interests: 300 }).map(([field, max]) =>
    body(field)
      .isString()
      .withMessage(`${field} must be a string`)
      .bail()
      .trim()
      .isLength({ max })
      .withMessage(`${field} must be ${max} characters or fewer`),
  ),
];

module.exports = { profileValidation };
