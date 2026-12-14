export const REDACTED = "[Filtered]"

/**
 * Masque la valeur des paramètres de query retenus par `isSensitiveKey`, sans parser l'URL : chemin, ordre et
 * encodage restent intacts. La query court du premier `?` au `#` suivant, même quand un `#` précède ce `?` (URL
 * malformée) : on masque plutôt que de laisser passer un jeton.
 */
export const redactUrlQueryParams = (url: string, isSensitiveKey: (key: string) => boolean): string => {
  const queryStart = url.indexOf("?")
  if (queryStart === -1) return url
  const hashStart = url.indexOf("#", queryStart)
  const query = url.slice(queryStart + 1, hashStart === -1 ? undefined : hashStart)
  const redactedQuery = query
    .split("&")
    .map((pair) => {
      const separator = pair.indexOf("=")
      if (separator === -1) return pair
      const rawKey = pair.slice(0, separator)
      let key = rawKey
      try {
        key = decodeURIComponent(rawKey)
      } catch {
        // clé mal encodée : on la compare telle quelle
      }
      return isSensitiveKey(key) ? `${rawKey}=${REDACTED}` : pair
    })
    .join("&")
  return url.slice(0, queryStart + 1) + redactedQuery + (hashStart === -1 ? "" : url.slice(hashStart))
}
