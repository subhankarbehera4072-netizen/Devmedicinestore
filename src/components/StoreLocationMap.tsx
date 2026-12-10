import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Navigation, Search } from 'lucide-react';

interface LatLng {
  lat: number;
  lng: number;
}

interface StoreLocationMapProps {
  storeName: string;
  address: string;
  landmark?: string;
  phone?: string;
  openHours?: string;
  googleMapsUrl?: string;
  storeLat?: number;
  storeLng?: number;
  pickerMode?: boolean;
  onSelectPosition?: (coords: LatLng) => void;
  heightClass?: string;
}

const NEUTRAL_DEFAULT_CENTER: LatLng = { lat: 22.54992, lng: 0 };

interface LatLngLike {
  lat: number | (() => number);
  lng: number | (() => number);
}

function extractLatLng(loc: LatLngLike | null | undefined): LatLng | null {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
  const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    return { lat, lng };
  }
  return null;
}

function StoreMapCanvas({
  storeName,
  address,
  landmark,
  phone,
  openHours,
  storeLat,
  storeLng,
  pickerMode,
  onSelectPosition,
  heightClass,
}: Omit<StoreLocationMapProps, 'googleMapsUrl'>) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [infoOpen, setInfoOpen] = useState(!pickerMode);
  const [resolvedPos, setResolvedPos] = useState<LatLng | null>(
    typeof storeLat === 'number' && typeof storeLng === 'number'
      ? { lat: storeLat, lng: storeLng }
      : null
  );
  const [lookupError, setLookupError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searching, setSearching] = useState(false);

  const lastFetchedKeyRef = useRef<string>('');
  const inFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const hasSavedCoords =
    typeof storeLat === 'number' &&
    typeof storeLng === 'number' &&
    Number.isFinite(storeLat) &&
    Number.isFinite(storeLng);

  // Sync saved coordinates whenever Admin updates them
  useEffect(() => {
    if (hasSavedCoords) {
      const next = { lat: storeLat as number, lng: storeLng as number };
      setResolvedPos(next);
      if (map) {
        map.panTo(next);
        map.setZoom(16);
      }
    }
  }, [hasSavedCoords, storeLat, storeLng, map]);

  // If no explicit coordinates are saved yet, resolve the store address live via Places API (New)
  const addressKey = !hasSavedCoords ? address.trim() : '';

  useEffect(() => {
    if (!addressKey || !placesLib) return;
    if (lastFetchedKeyRef.current === addressKey) return;

    let cancelled = false;
    const run = async () => {
      try {
        const { places } = await placesLib.Place.searchByText({
          textQuery: addressKey,
          fields: ['location', 'displayName', 'formattedAddress'],
          region: 'IN',
        });
        if (cancelled) return;
        lastFetchedKeyRef.current = addressKey;
        const firstLoc = extractLatLng(places?.[0]?.location);
        if (firstLoc) {
          setResolvedPos(firstLoc);
          setLookupError('');
        } else {
          setLookupError('Pin not auto-resolved for this text address yet. Use the directions link or set pin in Admin.');
        }
      } catch (err) {
        if (cancelled) return;
        lastFetchedKeyRef.current = addressKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setLookupError('Unable to locate map pin automatically right now.');
      }
    };

    if (inFlightRef.current?.key === addressKey) {
      void inFlightRef.current.promise;
    } else {
      const promise = run().finally(() => {
        if (inFlightRef.current?.key === addressKey) {
          inFlightRef.current = null;
        }
      });
      inFlightRef.current = { key: addressKey, promise };
    }

    return () => {
      cancelled = true;
    };
  }, [addressKey, placesLib]);

  // Center map once resolvedPos becomes available
  useEffect(() => {
    if (!map || !resolvedPos) return;
    map.panTo(resolvedPos);
    if ((map.getZoom() || 0) < 13) {
      map.setZoom(16);
    }
  }, [map, resolvedPos]);

  const handleAdminSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q || !placesLib) return;
    setSearching(true);
    setLookupError('');
    try {
      const { places } = await placesLib.Place.searchByText({
        textQuery: q,
        fields: ['location', 'displayName', 'formattedAddress'],
        region: 'IN',
      });
      const firstLoc = extractLatLng(places?.[0]?.location);
      if (firstLoc) {
        setResolvedPos(firstLoc);
        if (map) {
          map.panTo(firstLoc);
          map.setZoom(16);
        }
        if (onSelectPosition) {
          onSelectPosition(firstLoc);
        }
      } else {
        setLookupError('No matching place found. Try typing a nearby landmark or click directly on the map.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
      setLookupError('Location search failed. You can still click directly on the map to place your pin.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3">
      {pickerMode ? (
        <form onSubmit={handleAdminSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search area or shop (e.g., Ichhapur, Bahanaga, Balasore 756042)..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-600"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchText.trim()}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
          >
            {searching ? 'Searching...' : 'Find on Map'}
          </button>
        </form>
      ) : null}

      <div className={`w-full ${heightClass || 'h-[380px] sm:h-[440px]'} rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative`}>
        <GoogleMap
          mapId="DEMO_MAP_ID"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          defaultCenter={resolvedPos || NEUTRAL_DEFAULT_CENTER}
          defaultZoom={resolvedPos ? 16 : 3}
          gestureHandling="cooperative"
          onClick={(ev) => {
            if (!pickerMode || !ev.detail.latLng) return;
            const clicked = {
              lat: Number(ev.detail.latLng.lat.toFixed(6)),
              lng: Number(ev.detail.latLng.lng.toFixed(6)),
            };
            setResolvedPos(clicked);
            if (onSelectPosition) {
              onSelectPosition(clicked);
            }
          }}
        >
          {resolvedPos ? (
            <>
              <AdvancedMarker
                ref={markerRef}
                position={resolvedPos}
                title={storeName}
                onClick={() => setInfoOpen((prev) => !prev)}
              >
                <Pin background="#047857" borderColor="#064e3b" glyphColor="#ffffff" scale={1.15} />
              </AdvancedMarker>

              {infoOpen && marker && !pickerMode ? (
                <InfoWindow anchor={marker} maxWidth={260} onCloseClick={() => setInfoOpen(false)}>
                  <div className="text-xs text-slate-800 space-y-1 p-0.5">
                    <p className="font-bold text-slate-900 text-sm">{storeName}</p>
                    <p className="text-slate-600 leading-snug">{address}</p>
                    {landmark ? <p className="text-emerald-700 font-medium">{landmark}</p> : null}
                    {phone ? <p className="font-mono text-slate-700">{phone}</p> : null}
                    {openHours ? <p className="text-slate-500">{openHours}</p> : null}
                  </div>
                </InfoWindow>
              ) : null}
            </>
          ) : null}
        </GoogleMap>
      </div>

      {pickerMode ? (
        <p className="text-xs text-slate-500">
          Tip: Search your town/landmark above or click directly anywhere on the map to set the exact pin for your pharmacy.
        </p>
      ) : null}

      {lookupError ? <p className="text-xs text-amber-800">{lookupError}</p> : null}
    </div>
  );
}

export function buildDirectionsUrl(params: {
  googleMapsUrl?: string;
  storeLat?: number;
  storeLng?: number;
  address: string;
}): string {
  if (params.googleMapsUrl && /^https?:\/\//i.test(params.googleMapsUrl.trim())) {
    return params.googleMapsUrl.trim();
  }
  if (
    typeof params.storeLat === 'number' &&
    typeof params.storeLng === 'number' &&
    Number.isFinite(params.storeLat) &&
    Number.isFinite(params.storeLng)
  ) {
    return `https://www.google.com/maps/dir/?api=1&destination=${params.storeLat},${params.storeLng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(params.address)}`;
}

export function StoreLocationMap(props: StoreLocationMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
  const directionsUrl = buildDirectionsUrl({
    googleMapsUrl: props.googleMapsUrl,
    storeLat: props.storeLat,
    storeLng: props.storeLng,
    address: props.address,
  });

  if (!apiKey) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-center space-y-3">
        <MapPin className="w-7 h-7 text-emerald-700 mx-auto" />
        <p className="text-sm font-semibold text-slate-900">{props.storeName}</p>
        <p className="text-xs text-slate-600">{props.address}</p>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
        >
          <Navigation className="w-3.5 h-3.5" />
          Open in Google Maps
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    );
  }

  return (
    <APIProvider apiKey={apiKey} libraries={['marker', 'places']} language="en" region="IN">
      <StoreMapCanvas {...props} />
    </APIProvider>
  );
}
