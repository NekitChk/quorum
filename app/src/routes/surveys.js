import { publishResponse } from '../events.js';
import { Router } from 'express';
import { fail } from '../errors.js';
import * as surveys from '../surveys.js';

function validateSurveyId(req, res, next, id) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
        fail(404, 'Survey not found');
    }
    next();
}

export const surveysRouter = Router();

surveysRouter.param('id', validateSurveyId);

surveysRouter
    .route('/surveys')
    .get(async (req, res) => {
        res.json(await surveys.listSurveys(req.browserKey));
    })
    .post(async (req, res) => {
        const draft = await surveys.saveSurvey(null, req.browserKey, req.body);
        res.status(201).json(draft);
    });

surveysRouter
    .route('/surveys/:id')
    .get(async (req, res) => {
        res.json(await surveys.ownerView(req.params.id, req.browserKey));
    })
    .put(async (req, res) => {
        res.json(await surveys.saveSurvey(req.params.id, req.browserKey, req.body));
    })
    .delete(async (req, res) => {
        await surveys.removeSurvey(req.params.id, req.browserKey);
        res.sendStatus(204);
    });

surveysRouter.patch('/surveys/:id/status', async (req, res) => {
    res.json(await surveys.changeStatus(req.params.id, req.browserKey, req.body?.status));
});

surveysRouter.get('/surveys/:id/results', async (req, res) => {
    res.json(await surveys.results(req.params.id, req.browserKey));
});

export const publicRouter = Router();

publicRouter.param('id', validateSurveyId);

publicRouter.get('/:id', async (req, res) => {
    res.json(await surveys.publicView(req.params.id, req.browserKey));
});

publicRouter.post('/:id/responses', async (req, res) => {
    const { params, browserKey, body } = req;
    const response = await surveys.submit(params.id, browserKey, body?.answers);
    await publishResponse(response.responseId, params.id);
    res.status(201).json(response);
});
