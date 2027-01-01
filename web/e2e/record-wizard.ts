import { expect, type Locator } from '@playwright/test';

export async function next(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Next', exact: true }).click();
}

export async function skip(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Skip', exact: true }).click();
}

async function optionalText(dialog: Locator, label: string, value?: string) {
  await expect(dialog.getByLabel(label, { exact: true })).toBeVisible();
  if (value === undefined) await skip(dialog);
  else {
    await dialog.getByLabel(label, { exact: true }).fill(value);
    await next(dialog);
  }
}

export async function vehicleWizard(dialog: Locator, values: {
  name: string; type?: 'Car' | 'Motorcycle / scooter'; brand?: string;
  model?: string; plate?: string; year?: string; mileage?: string;
}) {
  await dialog.getByRole('radio', { name: values.type ?? 'Car', exact: true }).click();
  await dialog.getByLabel('Vehicle name', { exact: true }).fill(values.name);
  await next(dialog);
  await optionalText(dialog, 'Brand', values.brand);
  await optionalText(dialog, 'Model', values.model);
  await optionalText(dialog, 'Plate number', values.plate);
  await optionalText(dialog, 'Year', values.year);
  await expect(dialog.getByLabel('Mileage (km)', { exact: true })).toBeVisible();
  if (values.mileage !== undefined) await dialog.getByLabel('Mileage (km)', { exact: true }).fill(values.mileage);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}

export async function petWizard(dialog: Locator, values: {
  name: string; breed?: string; color?: string; birthday?: string;
  neutered?: boolean; chipped?: boolean;
}) {
  await dialog.getByLabel('Pet name', { exact: true }).fill(values.name);
  await next(dialog);
  await optionalText(dialog, 'Breed', values.breed);
  await optionalText(dialog, 'Color', values.color);
  await optionalText(dialog, 'Birthday', values.birthday);
  if (values.neutered !== undefined) await dialog.getByLabel('Neutered', { exact: true }).setChecked(values.neutered);
  if (values.chipped !== undefined) await dialog.getByLabel('Chipped', { exact: true }).setChecked(values.chipped);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}

export async function documentWizard(dialog: Locator, values: {
  name: string; type?: string; reference?: string; issue?: string; expiry?: string;
  reminder?: string; priority?: string; attach?: () => Promise<void>;
}) {
  await dialog.getByLabel('Document name', { exact: true }).fill(values.name);
  await next(dialog);
  await optionalText(dialog, 'Document type', values.type);
  await optionalText(dialog, 'Reference', values.reference);
  await optionalText(dialog, 'Issue date', values.issue);
  await optionalText(dialog, 'Expiry date', values.expiry);
  await optionalText(dialog, 'Reminder days before expiry (0 = none)', values.reminder);
  if (values.expiry) {
    await expect(dialog.getByLabel('Expiry priority', { exact: true })).toBeVisible();
    if (values.priority) await dialog.getByLabel('Expiry priority', { exact: true }).selectOption(values.priority);
    await next(dialog);
  }
  if (values.attach) await values.attach();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
}
