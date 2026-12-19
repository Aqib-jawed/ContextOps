import { Types } from 'mongoose';
import { WebhookDeliveryModel, type WebhookKind } from './webhook-delivery.model';

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: unknown }).code === 11000
  );
}

export interface IdempotentKey {
  serviceId: string;
  kind: WebhookKind;
  eventId: string;
}

export type IdempotentResult<T> = { duplicate: true } | { duplicate: false; value: T };

export async function runIdempotentWebhook<T>(
  key: IdempotentKey,
  handler: () => Promise<T>,
): Promise<IdempotentResult<T>> {
  const serviceObjectId = new Types.ObjectId(key.serviceId);
  let deliveryId: Types.ObjectId;

  try {
    const delivery = await WebhookDeliveryModel.create({
      serviceId: serviceObjectId,
      kind: key.kind,
      eventId: key.eventId,
      status: 'processing',
    });
    deliveryId = delivery._id;
  } catch (err: unknown) {
    if (isDuplicateKeyError(err)) {
      return { duplicate: true };
    }
    throw err;
  }

  try {
    const value = await handler();
    await WebhookDeliveryModel.findByIdAndUpdate(deliveryId, {
      $set: { status: 'done' },
    }).exec();
    return { duplicate: false, value };
  } catch (err: unknown) {
    // Delete the delivery marker so a legitimate retry can succeed.
    await WebhookDeliveryModel.findByIdAndDelete(deliveryId).exec();
    throw err;
  }
}
