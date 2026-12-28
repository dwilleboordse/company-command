// Profile photos: storage bucket "avatars", one file per person, named by their account id.
// The bucket has the same limits (supabase/migrations/20261228120000_avatar_photos.sql).
export const AVATAR_BUCKET = 'avatars'
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export function avatarFileError(file) {
  if (!AVATAR_TYPES.includes(file?.type)) return 'Use a JPG, PNG or WebP photo.'
  if (file.size > AVATAR_MAX_BYTES) return 'That photo is over 5 MB. Use a smaller one.'
  return ''
}

// The file keeps its name when someone picks a new photo, so the link carries a version:
// without it, browsers would go on showing the old one from their cache.
export const versionedPhotoUrl = (publicUrl, now) => `${publicUrl}?v=${now}`

export async function saveAvatar(client, profileId, file, now = Date.now()) {
  const problem = avatarFileError(file)
  if (problem) throw new Error(problem)
  const bucket = client.storage.from(AVATAR_BUCKET)
  const { error: uploadError } = await bucket.upload(profileId, file, { upsert: true, contentType: file.type })
  if (uploadError) throw uploadError
  const url = versionedPhotoUrl(bucket.getPublicUrl(profileId).data.publicUrl, now)
  const { data, error } = await client.from('profiles').update({ avatar_url: url }).eq('id', profileId).select('id')
  if (error) throw error
  if (!data?.length) throw new Error('No account was updated.')
  return url
}
