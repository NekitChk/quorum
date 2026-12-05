import { Router } from 'express';
import { requireUser } from '../auth.js';
import { fail } from '../errors.js';
import * as surveys from '../surveys.js';

function validateSurveyId(req, res, next, id) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
        fail(404, 'Survey not found');
    }
    next();
}

export const surveysRouter = Router();

surveysRouter.use('/surveys', requireUser);
surveysRouter.param('id', validateSurveyId);

surveysRouter.post('/surveys/claim', async (req, res) => {
    const claimed = await surveys.claimLegacySurveys(req.user.id, req.browserKey);
    res.json({ claimed });
});

surveysRouter
    .route('/surveys')
    .get(async (req, res) => {
        res.json(await surveys.listSurveys(req.user.id));
    })
    .post(async (req, res) => {
        const draft = await surveys.saveSurvey(null, req.user.id, req.body);
        res.status(201).json(draft);
    });

surveysRouter
    .route('/surveys/:id')
    .get(async (req, res) => {
        res.json(await surveys.ownerView(req.params.id, req.user.id));
    })
    .put(async (req, res) => {
        res.json(await surveys.saveSurvey(req.params.id, req.user.id, req.body));
    })
    .delete(async (req, res) => {
        await surveys.removeSurvey(req.params.id, req.user.id);
        res.sendStatus(204);
    });

surveysRouter.patch('/surveys/:id/status', async (req, res) => {
    res.json(await surveys.changeStatus(req.params.id, req.user.id, req.body?.status));
});

surveysRouter.get('/surveys/:id/results', async (req, res) => {
    res.json(await surveys.results(req.params.id, req.user.id));
});

export const publicRouter = Router();

publicRouter.param('id', validateSurveyId);

publicRouter.get('/:id', async (req, res) => {
    res.json(await surveys.publicView(req.params.id, req.browserKey, req.user?.id));
});

publicRouter.post('/:id/responses', async (req, res) => {
    const { params, browserKey, user, body } = req;
    const response = await surveys.submit(params.id, browserKey, user?.id, body?.answers);
    res.status(201).json(response);
});
