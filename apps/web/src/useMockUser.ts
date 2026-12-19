import { MOCK_USERS, type UserId } from '@ticket-booking/shared';
import { useState } from 'react';

const STORAGE_KEY = 'mock-user';

/**
 * Remembers who is booking. Uses sessionStorage, which each browser tab has to
 * itself, so two tabs can act as two different buyers.
 */
export function useMockUser(): [UserId, (id: UserId) => void] {
  const [userId, setUserId] = useState<UserId>(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    return (MOCK_USERS.find(({ id }) => id === saved) ?? MOCK_USERS[0]).id;
  });

  return [
    userId,
    (id) => {
      sessionStorage.setItem(STORAGE_KEY, id);
      setUserId(id);
    },
  ];
}
