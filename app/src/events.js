import { Kafka, Partitioners } from 'kafkajs';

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

const producer = kafka.producer({ createPartitioner: Partitioners.DefaultPartitioner });
export async function connectPublisher() {
    await ensureTopic();
    await producer.connect();
}

export async function publishResponse(responseId, surveyId) {
    await producer.send({ topic, messages: [{ key: surveyId, value: JSON.stringify({
        type: 'response.submitted', version: 1, responseId, surveyId, submittedAt: new Date().toISOString(),
    }) }] });
}
