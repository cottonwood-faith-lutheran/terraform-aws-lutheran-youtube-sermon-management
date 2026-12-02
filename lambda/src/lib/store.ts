/**
 * DynamoDB access for the sermons table (partition key `videoId`).
 */
import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  ScanCommand,
  UpdateItemCommand,
  type AttributeValue,
} from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import type { Sermon, SermonPatch } from "./sermon.ts";

/** The subset of DynamoDBClient the store needs, so tests can fake it. */
export interface DynamoClient {
  send(command: GetItemCommand | PutItemCommand | ScanCommand | UpdateItemCommand): Promise<any>;
}

export class NotFoundError extends Error {
  constructor(videoId: string) {
    super(`Sermon ${videoId} not found`);
    this.name = "NotFoundError";
  }
}

function key(videoId: string): Record<string, AttributeValue> {
  return marshall({ videoId });
}

export function createStore(client: DynamoClient, tableName: string) {
  /** Writes the record only if no item with its videoId exists. Returns whether it was written. */
  async function insertIfMissing(sermon: Sermon): Promise<boolean> {
    try {
      await client.send(
        new PutItemCommand({
          TableName: tableName,
          Item: marshall(sermon, { removeUndefinedValues: true }),
          ConditionExpression: "attribute_not_exists(videoId)",
        }),
      );
      return true;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) return false;
      throw err;
    }
  }

  async function listAll(): Promise<Sermon[]> {
    const items: Sermon[] = [];
    let startKey: Record<string, AttributeValue> | undefined;
    do {
      const page = await client.send(new ScanCommand({ TableName: tableName, ExclusiveStartKey: startKey }));
      for (const item of page.Items ?? []) items.push(unmarshall(item) as Sermon);
      startKey = page.LastEvaluatedKey;
    } while (startKey);
    return items;
  }

  async function get(videoId: string): Promise<Sermon | null> {
    const result = await client.send(new GetItemCommand({ TableName: tableName, Key: key(videoId), ConsistentRead: true }));
    return result.Item ? (unmarshall(result.Item) as Sermon) : null;
  }

  /** Applies a staff edit to an existing record and returns the updated record. */
  async function update(videoId: string, patch: SermonPatch): Promise<Sermon> {
    const names: Record<string, string> = { "#videoId": "videoId" };
    const values: Record<string, unknown> = {};
    const setParts: string[] = [];
    const removeParts: string[] = [];

    Object.entries(patch.set).forEach(([field, value], i) => {
      names[`#s${i}`] = field;
      values[`:s${i}`] = value;
      setParts.push(`#s${i} = :s${i}`);
    });
    patch.remove.forEach((field, i) => {
      names[`#r${i}`] = field;
      removeParts.push(`#r${i}`);
    });

    const expression = [
      setParts.length ? `SET ${setParts.join(", ")}` : "",
      removeParts.length ? `REMOVE ${removeParts.join(", ")}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    try {
      const result = await client.send(
        new UpdateItemCommand({
          TableName: tableName,
          Key: key(videoId),
          UpdateExpression: expression,
          ConditionExpression: "attribute_exists(#videoId)",
          ExpressionAttributeNames: names,
          ...(setParts.length ? { ExpressionAttributeValues: marshall(values) } : {}),
          ReturnValues: "ALL_NEW",
        }),
      );
      return unmarshall(result.Attributes) as Sermon;
    } catch (err) {
      if (err instanceof ConditionalCheckFailedException) throw new NotFoundError(videoId);
      throw err;
    }
  }

  return { insertIfMissing, listAll, get, update };
}

export type SermonStore = ReturnType<typeof createStore>;
