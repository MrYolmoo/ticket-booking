import { MOCK_USERS, type UserId } from '@ticket-booking/shared';
import { Link, useNavigate } from 'react-router';
import { useMockUser } from './useMockUser.js';

export function App() {
  const [userId, setUserId] = useMockUser();
  const navigate = useNavigate();

  return (
    <>
      <header className="site-header">
        <Link to="/" className="site-name">
          Box office
        </Link>
        <label className="user-switcher">
          Booking as
          <select
            value={userId}
            onChange={(event) => {
              setUserId(event.target.value as UserId);
              // The open booking belongs to the previous user.
              void navigate('/');
            }}
          >
            {MOCK_USERS.map(({ id, name, city }) => (
              <option key={id} value={id}>
                {name}, {city}
              </option>
            ))}
          </select>
        </label>
      </header>
    </>
  );
}
