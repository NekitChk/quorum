import { Router } from 'express';
import { login, logout, register } from '../auth.js';
import { hasLegacySurveys } from '../surveys.js';

export const authRouter = Router();

authRouter.get('/me', async (req, res) => {
    const { user, browserKey } = req;
    res.json({
        user,
        hasLegacySurveys: user ? await hasLegacySurveys(browserKey) : false,
    });
});

authRouter.post('/register', register);
authRouter.post('/login', login);
authRouter.post('/logout', logout);
