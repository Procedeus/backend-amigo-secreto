export interface ParticipantRecord {
  _id: string;
  name: string;
  email: string;
  gift: string;
}

export interface GroupRecord {
  _id: string;
  accountId: string;
  name: string;
  users: ParticipantRecord[];
  createdAt: string;
  updatedAt: string;
}

export interface AccountRecord {
  _id: string;
  username: string;
  passwordHash: string;
  createdAt: string;
}

export interface DrawNotificationResult {
  total: number;
  sent: number;
  failed: number;
  skippedConfig: boolean;
}

export interface AppBindings {
  Variables: {
    accountId: string;
  };
}
