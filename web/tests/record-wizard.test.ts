import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blank } from '../src/lib/model';
import { recordWizardSteps } from '../src/lib/record-wizard';
import { validDetails } from '../src/lib/server/validation';

test('record wizards expose each existing field and the vehicle plate separately', () => {
  const vehicle = blank('vehicle', null);
  const steps = recordWizardSteps(vehicle);
  assert.deepEqual(steps.map((step) => step.title), [
    'What kind of vehicle?', 'Vehicle name', 'Brand', 'Model', 'Plate number', 'Year', 'Mileage (km)'
  ]);
  assert.deepEqual(steps.map((step) => step.optional), [false, false, true, true, true, true, true]);
  vehicle.details.vehicle_type = 'car';
  vehicle.details.registration = 'AB 123';
  assert.equal(validDetails(vehicle), true);

  const pet = blank('pet', null);
  const petSteps = recordWizardSteps(pet);
  assert.deepEqual(petSteps.map((step) => step.title), [
    'Pet name', 'Breed', 'Color', 'Birthday', 'Pet status'
  ]);
  assert.deepEqual(petSteps.map((step) => step.optional), [false, true, true, true, true]);
  assert.equal(petSteps.at(-1)?.kind, 'pet_checks');
  pet.details.neutered = 'true';
  pet.details.chipped = 'false';
  assert.equal(validDetails(pet), true);
});

test('document expiry controls the priority step and retries preserve pet photo access', () => {
  const document = blank('document', null);
  const withoutExpiry = recordWizardSteps(document);
  assert.equal(withoutExpiry.some((step) => step.kind === 'priority'), false);
  assert.equal(withoutExpiry.at(-1)?.kind, 'attachments');
  document.details.expiry_date = '2030-01-02';
  const withExpiry = recordWizardSteps(document);
  assert.deepEqual(withExpiry.slice(-2).map((step) => step.kind), ['priority', 'attachments']);
  assert.equal(validDetails(document), true);
  delete document.details.expiry_date;
  assert.equal(recordWizardSteps(document).some((step) => step.kind === 'priority'), false);

  assert.deepEqual(recordWizardSteps(blank('pet', null), true).slice(-2).map((step) => step.kind),
    ['pet_checks', 'attachments']);
});
