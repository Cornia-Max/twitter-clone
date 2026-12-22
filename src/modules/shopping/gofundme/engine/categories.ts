export interface Category {
  id: string;
  name: string;
  /** Heading of its row: "Medical fundraisers". */
  plural: string;
  /** How many strangers a new fundraiser of this kind reaches without being shared, compared to the average. */
  pull: number;
}

const list = [
  { id: 'medical', name: 'Medical', plural: 'Medical fundraisers', pull: 1.4 },
  { id: 'memorial', name: 'Memorial', plural: 'Memorial fundraisers', pull: 1.5 },
  { id: 'emergency', name: 'Emergency', plural: 'Emergency fundraisers', pull: 1.5 },
  { id: 'nonprofit', name: 'Nonprofit', plural: 'Nonprofit fundraisers', pull: 1 },
  { id: 'education', name: 'Education', plural: 'Education fundraisers', pull: 0.9 },
  { id: 'animal', name: 'Animal', plural: 'Animal fundraisers', pull: 1.3 },
  { id: 'environment', name: 'Environment', plural: 'Environment fundraisers', pull: 0.7 },
  { id: 'business', name: 'Business', plural: 'Business fundraisers', pull: 0.5 },
  { id: 'community', name: 'Community', plural: 'Community fundraisers', pull: 0.9 },
  { id: 'competition', name: 'Competition', plural: 'Competition fundraisers', pull: 0.6 },
  { id: 'creative', name: 'Creative', plural: 'Creative fundraisers', pull: 0.6 },
  { id: 'event', name: 'Event', plural: 'Event fundraisers', pull: 0.6 },
  { id: 'faith', name: 'Faith', plural: 'Faith fundraisers', pull: 0.8 },
  { id: 'family', name: 'Family', plural: 'Family fundraisers', pull: 1 },
  { id: 'sports', name: 'Sports', plural: 'Sports fundraisers', pull: 0.7 },
  { id: 'travel', name: 'Travel', plural: 'Travel fundraisers', pull: 0.4 },
  { id: 'volunteer', name: 'Volunteer', plural: 'Volunteer fundraisers', pull: 0.7 },
  { id: 'wishes', name: 'Wishes', plural: 'Wishes fundraisers', pull: 0.6 }
] as const satisfies Category[];

export type CategoryId = (typeof list)[number]['id'];
export const CATEGORIES: readonly (Category & { id: CategoryId })[] = list;
export const categoryOf = (id: string): (Category & { id: CategoryId }) | undefined =>
  CATEGORIES.find((category) => category.id === id);
