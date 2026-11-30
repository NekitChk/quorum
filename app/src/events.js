import { Kafka, Partitioners } from 'kafkajs';
import { setTimeout as sleep } from 'node:timers/promises';
import { transaction } from './db.js';

const topic = process.env.KAFKA_TOPIC || 'survey.responses';
const kafka = new Kafka({
    clientId: 'survey-api',
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
});

async function ensureTopic() {
    const admin = kafka.admin();
    try {
        await admin.connect();
        await admin.createTopics({
            topics: [{ topic, numPartitions: 1, replicationFactor: 1 }],
            waitForLeaders: true,
        });
    } finally {
        await admin.disconnect();
    }
}

async function publishBatch(producer) {
    return transaction(async (db) => {
        const { rows } = await db.query(`
            SELECT id, survey_id, submitted_at
            FROM responses WHERE published_at IS NULL
            ORDER BY submitted_at LIMIT 25 FOR NO KEY UPDATE SKIP LOCKED
        `);
        if (!rows.length) return 0;

        const messages = rows.map((response) => ({
            key: response.survey_id,
            value: JSON.stringify({
                type: 'response.submitted',
                version: 1,
                responseId: response.id,
                surveyId: response.survey_id,
                submittedAt: response.submitted_at,
            }),
        }));
        await producer.send({ topic, messages });

        const responseIds = rows.map((response) => response.id);
        await db.query('UPDATE responses SET published_at=now() WHERE id=ANY($1::uuid[])', [responseIds]);
        return responseIds.length;
    });
}

export async function publishLoop() {
    const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
    while (true) {
        try {
            await ensureTopic();
            await producer.connect();
            while (true) {
                const sent = await publishBatch(producer);
                if (sent) console.log('Kafka messages produced:', sent);
                else await sleep(650);
            }
        } catch (error) {
            console.error('Kafka send delayed:', error.message);
            await producer.disconnect().catch(() => {});
            await sleep(2500);
        }
    }
}
