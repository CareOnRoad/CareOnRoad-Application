export const pushProviders = ["fcm", "apns", "webpush", "expo"] as const;
export type PushProvider = (typeof pushProviders)[number];

export const pushCredentialDisabledReasons = [
  "rotated",
  "user_revoked",
  "provider_invalid",
  "provider_invalid_expo",
  "device_limit",
  "admin_revoked"
] as const;
export type PushCredentialDisabledReason =
  (typeof pushCredentialDisabledReasons)[number];

export type DeviceDeliveryCredential = {
  id: string;
  deviceId: string;
  userId: string;
  provider: PushProvider;
  credentialFingerprint: string;
  credentialCiphertext?: string;
  credentialIv?: string;
  credentialTag?: string;
  encryptionKeyVersion: number;
  credentialVersion: number;
  enabled: boolean;
  lastRegisteredAt: Date;
  disabledAt?: Date;
  disabledReason?: PushCredentialDisabledReason;
  createdAt: Date;
  updatedAt: Date;
};

export type CreateDeviceDeliveryCredential = {
  id: string;
  deviceId: string;
  userId: string;
  provider: PushProvider;
  credentialFingerprint: string;
  credentialCiphertext: string;
  credentialIv: string;
  credentialTag: string;
  encryptionKeyVersion: number;
  credentialVersion: number;
  registeredAt: Date;
};

export interface DeviceDeliveryCredentialRepository {
  listActiveByUserId(userId: string): Promise<DeviceDeliveryCredential[]>;
  findActiveByDeviceForUpdate(deviceId: string): Promise<DeviceDeliveryCredential | undefined>;
  findActiveByFingerprintForUpdate(
    fingerprint: string
  ): Promise<DeviceDeliveryCredential | undefined>;
  create(input: CreateDeviceDeliveryCredential): Promise<DeviceDeliveryCredential>;
  disableForDevice(input: {
    deviceId: string;
    reason: PushCredentialDisabledReason;
    disabledAt: Date;
  }): Promise<DeviceDeliveryCredential | undefined>;
  disableForDeviceIds(input: {
    deviceIds: string[];
    reason: PushCredentialDisabledReason;
    disabledAt: Date;
  }): Promise<number>;
  disableIfCurrent(input: {
    id: string;
    expectedVersion: number;
    reason: ProviderInvalidDisabledReason;
    disabledAt: Date;
  }): Promise<DeviceDeliveryCredential | undefined>;
}

/**
 * Lý do vô hiệu hoá chỉ dành cho credential bị provider từ chối.
 * `provider_invalid` dùng cho FCM/APNS/WebPush, `provider_invalid_expo` cho Expo Push.
 */
export type ProviderInvalidDisabledReason = Extract<
  PushCredentialDisabledReason,
  "provider_invalid" | "provider_invalid_expo"
>;
