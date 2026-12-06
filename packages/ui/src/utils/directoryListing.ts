/** What the directory lists for a hub, taken from the hub card and cut to what the directory accepts. */
export interface CardListing {
  tags: string[];
  languages: string[];
  bio: string;
}

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 32;
const MAX_LANGUAGES = 5;
const MAX_BIO = 500;

export function cardListing(card: { description?: string | null; tags: string[]; languages: string[] }): CardListing {
  return {
    tags: card.tags.filter((t) => t.length >= 1 && t.length <= MAX_TAG_LENGTH).slice(0, MAX_TAGS),
    languages: card.languages.slice(0, MAX_LANGUAGES),
    bio: (card.description ?? "").slice(0, MAX_BIO),
  };
}
