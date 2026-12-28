import test from 'node:test'
import assert from 'node:assert/strict'
import { AVATAR_MAX_BYTES, avatarFileError, saveAvatar } from './avatarPhoto.js'

const photo = { type: 'image/jpeg', size: 30_000 }

function fakeClient({ uploadError = null, updateError = null, rows = [{ id: 'p1' }] } = {}) {
  const calls = []
  return {
    calls,
    storage: { from: bucket => ({
      upload: async (path, file, options) => { calls.push(['upload', bucket, path, options]); return { error: uploadError } },
      getPublicUrl: path => ({ data: { publicUrl: `https://files.example/${bucket}/${path}` } }),
    }) },
    from: table => ({ update: values => ({ eq: (column, id) => ({ select: async () => {
      calls.push(['update', table, values, column, id])
      return { data: updateError ? null : rows, error: updateError }
    } }) }) }),
  }
}

test('takes jpg, png and webp up to 5 MB, and says why for the rest', () => {
  for (const type of ['image/jpeg', 'image/png', 'image/webp']) assert.equal(avatarFileError({ type, size: AVATAR_MAX_BYTES }), '')
  assert.match(avatarFileError({ type: 'image/heic', size: 1 }), /JPG, PNG or WebP/)
  assert.match(avatarFileError({ type: 'image/svg+xml', size: 1 }), /JPG, PNG or WebP/)
  assert.match(avatarFileError({ type: 'image/png', size: AVATAR_MAX_BYTES + 1 }), /5 MB/)
  assert.match(avatarFileError(undefined), /JPG, PNG or WebP/)
})

test('one file per person, replaced by the next, with a fresh link each time', async () => {
  const client = fakeClient()
  const first = await saveAvatar(client, 'p1', photo, 1)
  const second = await saveAvatar(client, 'p1', photo, 2)
  assert.equal(first, 'https://files.example/avatars/p1?v=1')
  assert.notEqual(first, second)
  assert.deepEqual(client.calls[0], ['upload', 'avatars', 'p1', { upsert: true, contentType: 'image/jpeg' }])
  assert.deepEqual(client.calls[1], ['update', 'profiles', { avatar_url: first }, 'id', 'p1'])
})

test('a failed upload is reported and the profile keeps its old photo', async () => {
  const client = fakeClient({ uploadError: new Error('Bucket not found') })
  await assert.rejects(saveAvatar(client, 'p1', photo), /Bucket not found/)
  assert.deepEqual(client.calls.map(([kind]) => kind), ['upload'])
})

test('a profile that was not changed is reported too', async () => {
  await assert.rejects(saveAvatar(fakeClient({ updateError: new Error('denied') }), 'p1', photo), /denied/)
  await assert.rejects(saveAvatar(fakeClient({ rows: [] }), 'p1', photo), /No account/)
})
