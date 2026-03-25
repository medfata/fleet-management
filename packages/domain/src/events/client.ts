import { DomainEvent } from './base.js';

export type ClientRegistered = DomainEvent<{
  fullName: string;
  phone: string;
  email?: string;
  licenseNumber: string;
  licenseExpiry: string;
  nationalId?: string;
}>;

export type ClientBlacklisted = DomainEvent<{
  reason: string;
  blacklistedBy: string;
}>;

export type ClientDocumentUploaded = DomainEvent<{
  documentType: 'license' | 'national_id' | 'passport';
  fileUrl: string;
}>;
