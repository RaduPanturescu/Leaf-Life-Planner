import { fields, type Field } from './fields';
import type { Draft } from './model';

export type RecordWizardStep =
  | { kind: 'vehicle_type'; title: string; optional: false }
  | { kind: 'name'; title: string; optional: false }
  | { kind: 'detail'; title: string; optional: true; field: Field }
  | { kind: 'pet_checks'; title: string; optional: true }
  | { kind: 'priority'; title: string; optional: true }
  | { kind: 'attachments'; title: string; optional: true; photo: boolean };

export function recordWizardSteps(draft: Draft, recoveringPetPhoto = false): RecordWizardStep[] {
  const steps: RecordWizardStep[] = [];
  if (draft.kind === 'vehicle')
    steps.push({ kind: 'vehicle_type', title: 'What kind of vehicle?', optional: false });
  const name = draft.kind === 'vehicle' ? 'Vehicle name' : draft.kind === 'pet' ? 'Pet name' : 'Document name';
  steps.push({ kind: 'name', title: name, optional: false });
  for (const field of fields(draft)) {
    const title = field[0] === 'registration' ? 'Plate number' : field[1];
    steps.push({ kind: 'detail', title, optional: true, field });
  }
  if (draft.kind === 'pet') {
    steps.push({ kind: 'pet_checks', title: 'Pet status', optional: true });
    if (recoveringPetPhoto) steps.push({ kind: 'attachments', title: 'Profile photo', photo: true, optional: true });
  } else if (draft.kind === 'document') {
    if (draft.details.expiry_date) steps.push({ kind: 'priority', title: 'Expiry priority', optional: true });
    steps.push({ kind: 'attachments', title: 'Photos and PDFs', photo: false, optional: true });
  }
  return steps;
}
