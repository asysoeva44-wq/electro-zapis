import { Route, Routes } from 'react-router-dom';
import { AdminApp } from './admin/AdminApp';
import { BookingFlow } from './client/BookingFlow';
import { Home } from './client/Home';
import { MyBookings } from './client/MyBookings';

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/book" element={<BookingFlow />} />
      <Route path="/my" element={<MyBookings />} />
      <Route path="/admin/*" element={<AdminApp />} />
      <Route path="*" element={<Home />} />
    </Routes>
  );
}
