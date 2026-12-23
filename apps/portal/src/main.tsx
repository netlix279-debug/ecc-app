import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { initActionIcons } from '@ecc/ui';
import '@ecc/ui/icons.css';

// router data dipakai supaya halaman bisa menahan perpindahan saat ada isian yang belum disimpan (lihat jaga.ts)
const router = createBrowserRouter([{ path: '*', element: <App /> }]);
createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
initActionIcons();
