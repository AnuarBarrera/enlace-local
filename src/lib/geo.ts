// Autollenado de dirección: Geolocation API del navegador + geocodificación inversa de Nominatim (OpenStreetMap).
export interface GeoAddress { address: string; zone: string }

export function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) { reject(new Error('Tu navegador no permite ubicación.')); return; }
    navigator.geolocation.getCurrentPosition(resolve, (e) => {
      reject(new Error(e.code === e.PERMISSION_DENIED ? 'Permiso de ubicación denegado. Escribe la dirección.' : 'No se pudo obtener tu ubicación.'));
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
}

interface NominatimResult {
  display_name?: string;
  address?: Record<string, string | undefined>;
}

export async function reverseGeocode(lat: number, lon: number): Promise<GeoAddress> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&accept-language=es&zoom=18`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudo convertir tu ubicación en dirección.');
  const data = (await res.json()) as NominatimResult;
  const a = data.address ?? {};
  const street = [a.road, a.house_number].filter(Boolean).join(' ');
  const colonia = a.neighbourhood ?? a.suburb ?? a.quarter ?? '';
  const city = a.city ?? a.town ?? a.village ?? a.municipality ?? '';
  const parts = [street, colonia, city, a.state, a.postcode].filter(Boolean);
  const address = (parts.length >= 2 ? parts.join(', ') : data.display_name ?? `${lat.toFixed(5)}, ${lon.toFixed(5)}`).slice(0, 300);
  const zone = ([colonia, city].filter(Boolean).join(', ') || city || 'Mi zona').slice(0, 80);
  return { address, zone };
}

export async function locateAddress(): Promise<GeoAddress> {
  const pos = await getPosition();
  return reverseGeocode(pos.coords.latitude, pos.coords.longitude);
}
