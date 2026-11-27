// Diem vao cua ham AWS Lambda: noi logic (core.mjs) voi DynamoDB va Internet.
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand
} from '@aws-sdk/lib-dynamodb';
import { createHandler } from './core.mjs';

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const TABLE = process.env.CACHE_TABLE;

// Bo nho dem tren DynamoDB. Khoa phan vung: pk = 'forecast#<ma thanh pho>'.
const store = {
  async get(key) {
    const res = await ddb.send(
      new GetCommand({ TableName: TABLE, Key: { pk: 'forecast#' + key } }));
    return res.Item ?? null;
  },
  async put(key, payload, expiresAt) {
    const item = { pk: 'forecast#' + key, payload, expiresAt };
    await ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
  }
};

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error('Open-Meteo tra ve ma ' + res.status);
  return res.json();
}

export const handler = createHandler({ store, fetchJson });
