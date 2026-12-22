export type AlertPreview =
  | {
      available: false;
    }
  | {
      available: true;
      revision: string;
      subject: string;
      title: string;
      description: string;
      outlet: string;
      path: string;
      audience: number;
      remaining: number;
      status:
        | "ready"
        | "empty"
        | "limit"
        | "queued"
        | "submitting"
        | "submitted";
    };

export type AlertConfirmation = {
  confirm: true;
  revision: string;
  subject: string;
  audience: number;
};
