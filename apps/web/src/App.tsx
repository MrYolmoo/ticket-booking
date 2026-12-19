import { MOCK_USERS, type UserId } from '@ticket-booking/shared';
import { Link, Route, Routes, useNavigate } from 'react-router';
import { BookingPage } from './BookingPage.js';
import { EventPage } from './EventPage.js';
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

      {/* Remounting on a user change clears the previous user's selection. */}
      <Routes key={userId}>
        <Route path="/bookings/:bookingId" element={<BookingPage userId={userId} />} />
        <Route path="*" element={<EventPage userId={userId} />} />
      </Routes>
    </>
  );
}
