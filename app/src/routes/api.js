import express from 'express';
import { identify } from '../auth.js';
import { fail } from '../errors.js';
import { authRouter } from './auth.js';
import { publicRouter, surveysRouter } from './surveys.js';

export const apiRouter = express.Router();

apiRouter.use(express.json({ limit: '100kb' }));

apiRouter.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');

    if (['POST', 'PATCH', 'PUT'].includes(req.method) && !req.is('application/json')) {
        fail(415, 'Awaiting application/json.');
    }

    if (req.method !== 'GET') {
        const path = req.path;
        res.on('finish', () => console.log(req.method, path, res.statusCode));
    }

    next();
});

apiRouter.use(identify);
apiRouter.use('/auth', authRouter);
apiRouter.use(surveysRouter);
apiRouter.use('/public', publicRouter);
apiRouter.use((req, res) => res.status(404).json({ error: ' API Method not found' }));
