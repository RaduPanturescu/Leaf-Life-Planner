import assert from 'node:assert/strict';
import { blank, type Member } from '../src/lib/model';
import { planner } from '../src/lib/server/read';
import { mutate } from '../src/lib/server/write';
import { GET } from '../src/routes/file/[id]/+server';

export async function checkPetPhotos(env: App.Platform['env'], owner: Member, other: Member) {
  const pet = { ...blank('pet'), title: 'Milo', details: { entity_type: 'record' as const } };
  const save = { op: 'save' as const, item: pet, keep: [] };
  const id = crypto.randomUUID();
  await mutate(env, owner, { ...save, createId: id });
  let current = (await planner(env.DB, owner.id)).find((item) => item.id === id)!;
  const png = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1])], 'pet.png', {
    type: 'image/png'
  });
  const pdf = new File(['%PDF-test'], 'pet.pdf', { type: 'application/pdf' });
  const edit = () => ({ ...save, id, version: current.updated_at });
  await assert.rejects(mutate(env, owner, edit(), [pdf]));
  await assert.rejects(mutate(env, owner, edit(), [png, png]));
  await assert.rejects(mutate(env, owner, edit(), [
    new File([new Uint8Array(1048577)], 'large.png', { type: 'image/png' })
  ]));
  await assert.rejects(mutate(env, owner, edit(), [
    new File(['not a PNG'], 'bad.png', { type: 'image/png' })
  ]));
  await assert.rejects(mutate(env, other, edit(), [png]));
  await mutate(env, owner, edit(), [png]);
  current = (await planner(env.DB, owner.id)).find((item) => item.id === id)!;
  assert.equal(current.files.length, 1);
  const first = current.files[0].id;
  assert.equal((await env.FILES.get(first))?.size, png.size);
  assert.equal((await planner(env.DB, other.id)).some((item) => item.id === id), false);
  const download = async (user: Member, file: string) =>
    GET({ locals: { user }, platform: { env }, params: { id: file } } as Parameters<typeof GET>[0]);
  const response = await download(owner, first);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/png');
  await assert.rejects(download(other, first));
  await assert.rejects(mutate(env, owner, { ...edit(), keep: [first] }, [png]));
  await assert.rejects(mutate(env, owner, { ...edit(), version: '2000-01-01T00:00:00.000Z' }, [png]));
  assert.equal((await planner(env.DB, owner.id)).find((item) => item.id === id)!.files[0].id, first);
  await mutate(env, owner, edit(), [png]);
  current = (await planner(env.DB, owner.id)).find((item) => item.id === id)!;
  assert.equal(current.files.length, 1);
  assert.notEqual(current.files[0].id, first);
  assert.equal(await env.FILES.get(first), null);
  await assert.rejects(download(owner, first));
  await mutate(env, owner, { op: 'delete', id });
  assert.equal(await env.FILES.get(current.files[0].id), null);
}
