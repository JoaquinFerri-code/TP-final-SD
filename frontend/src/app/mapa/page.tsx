/** Mapa en vivo de las mascotas con collar (protegida). La pantalla está en `MapScreen`. */
import { RequireAuth } from '@/components/RequireAuth';
import { MapScreen } from './MapScreen';

export default function MapPage() {
  return (
    <RequireAuth>
      <MapScreen />
    </RequireAuth>
  );
}
