/** Stand-ins for real accounts: authentication is out of scope for this assignment. */
export const MOCK_USERS = [
  { id: 'aiko', name: 'Aiko', city: 'Tokyo' },
  { id: 'liam', name: 'Liam', city: 'London' },
  { id: 'maya', name: 'Maya', city: 'São Paulo' },
  { id: 'noah', name: 'Noah', city: 'New York' },
] as const;

export type UserId = (typeof MOCK_USERS)[number]['id'];
