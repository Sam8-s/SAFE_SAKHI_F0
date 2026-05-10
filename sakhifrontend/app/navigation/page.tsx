"use client";

import { useState, useEffect, useRef } from "react";
import indiaRegions from "../../data/indiaRegions.json";
import { Navbar } from "@/components/navbar";
import { useRouter } from "next/navigation";
import { Geolocation } from "@capacitor/geolocation";

const crimeData = [
  { city: "Agra", risk: "Orange", total: 764, score: 37.62 },
  { city: "Ahmedabad", risk: "Red", total: 1817, score: 36.76 },
  { city: "Bangalore", risk: "Orange", total: 3588, score: 37.93 },
  { city: "Bhopal", risk: "Orange", total: 690, score: 37.75 },
  { city: "Chennai", risk: "Red", total: 2493, score: 36.94 },
  { city: "Delhi", risk: "Red", total: 5400, score: 36.9 },
  { city: "Faridabad", risk: "Orange", total: 354, score: 37.46 },
  { city: "Ghaziabad", risk: "Orange", total: 704, score: 38.04 },
  { city: "Hyderabad", risk: "Orange", total: 2881, score: 37.77 },
  { city: "Indore", risk: "Red", total: 699, score: 36.37 },
  { city: "Jaipur", risk: "Orange", total: 1479, score: 37.82 },
  { city: "Kolkata", risk: "Orange", total: 2518, score: 37.69 },
  { city: "Lucknow", risk: "Orange", total: 1456, score: 37.62 },
  { city: "Mumbai", risk: "Orange", total: 4415, score: 37.27 },
  { city: "Pune", risk: "Orange", total: 2212, score: 38.65 },
];

function speak(text: string) {
  if (typeof window !== "undefined" && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    // Removed specific language requirement to ensure it works on all devices
    utterance.rate = 1;
    window.speechSynthesis.speak(utterance);
  }
}

export default function NavigationPage() {
  const router = useRouter();
  const [userLocation, setUserLocation] = useState<any>(null);
  const [isAutoCenter, setIsAutoCenter] = useState(true);
  const [routingControl, setRoutingControl] = useState<any>(null);
  const [instructionText, setInstructionText] = useState("");

  // Custom Search State
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [destName, setDestName] = useState("");

  const mapRef = useRef<any>(null);
  const mapObj = useRef<any>(null);
  const leafletRef = useRef<any>(null);
  const userMarkerRef = useRef<any>(null);
  const isAutoCenterRef = useRef(true);
  const destLatRef = useRef<number | null>(null);
  const destLonRef = useRef<number | null>(null);
  const hasInitializedRouteRef = useRef(false);

  // Parse URL parameters for automatic navigation
  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const lat = params.get("lat");
      const lon = params.get("lon");
      const name = params.get("name");
      if (lat && lon) {
        destLatRef.current = parseFloat(lat);
        destLonRef.current = parseFloat(lon);
      }
      if (name) {
        setDestName(decodeURIComponent(name));
      }
    }
  }, []);

  // Live GPS Tracking
  useEffect(() => {
    let watchId: string;
    const startWatch = async () => {
      try {
        try {
          await Geolocation.requestPermissions();
        } catch (permErr) {
          console.warn("requestPermissions failed or not supported, proceeding anyway", permErr);
        }

        watchId = await Geolocation.watchPosition(
          { enableHighAccuracy: true },
          (pos, err) => {
            if (err || !pos) {
              console.warn("watchPosition error", err);
              return;
            }
            const newLat = pos.coords.latitude;
            const newLon = pos.coords.longitude;
            setUserLocation({ lat: newLat, lon: newLon });

            const L = leafletRef.current;
            if (L && mapObj.current) {
              if (!userMarkerRef.current) {
                const userIcon = L.divIcon({
                  html: `<div style="width:24px;height:24px;background:#3B82F6;border:3px solid white;border-radius:50%;box-shadow:0 0 15px rgba(59,130,246,0.5);"></div>`,
                  className: "",
                  iconSize: [24, 24],
                });
                userMarkerRef.current = L.marker([newLat, newLon], {
                  icon: userIcon,
                  zIndexOffset: 1000,
                }).addTo(mapObj.current);
              } else {
                userMarkerRef.current.setLatLng([newLat, newLon]);
              }

              if (isAutoCenterRef.current && !routingControl) {
                mapObj.current.panTo([newLat, newLon]);
              }

              // Trigger initial route if came from crime-zones
              if (destLatRef.current && destLonRef.current && !hasInitializedRouteRef.current) {
                hasInitializedRouteRef.current = true;
                startNavigation(destLatRef.current, destLonRef.current, newLat, newLon);
              }
            }
          }
        );
      } catch (err) {
        console.error("Geolocation Error:", err);
        alert("Location access denied. Please enable GPS to use navigation.");
      }
    };
    startWatch();

    return () => {
      if (watchId) {
        Geolocation.clearWatch({ id: watchId });
      }
    };
  }, []);

  // Map Initialization
  useEffect(() => {
    if (document.getElementById("leaflet-css")) return;

    // Inject custom CSS to make Routing panel look modern
    const customStyle = document.createElement("style");
    customStyle.innerHTML = `
      .leaflet-routing-container {
        background: white !important;
        color: #333 !important;
        border-radius: 16px !important;
        border: none !important;
        box-shadow: 0 4px 15px rgba(0,0,0,0.1) !important;
        padding: 15px !important;
        margin-top: 20px !important;
        margin-right: 20px !important;
        max-width: 300px !important;
      }
      .leaflet-routing-alt h2 { color: #2563EB !important; font-size: 16px !important; }
      .leaflet-routing-alt h3 { color: #555 !important; font-size: 14px !important; }
      .leaflet-control-zoom { border: none !important; box-shadow: 0 4px 15px rgba(0,0,0,0.1) !important; }
    `;
    document.head.appendChild(customStyle);

    const cssLinks = [
      "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
      "https://unpkg.com/leaflet-routing-machine@latest/dist/leaflet-routing-machine.css",
    ];

    cssLinks.forEach((href, index) => {
      const link = document.createElement("link");
      if (index === 0) link.id = "leaflet-css";
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
    });

    const loadScript = (src: string) => {
      return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.body.appendChild(script);
      });
    };

    const initScripts = async () => {
      try {
        await loadScript("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js");
        leafletRef.current = (window as any).L;
        await loadScript("https://unpkg.com/leaflet-routing-machine@latest/dist/leaflet-routing-machine.js");

        const L = leafletRef.current;
        if (!L || mapObj.current) return;

        mapObj.current = L.map(mapRef.current, {
          zoomControl: false
        }).setView([22.5937, 78.9629], 5);

        // Add Bright and Colorful Google Maps Tile Layer
        L.tileLayer("https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", {
          attribution: "© Google Maps",
          maxZoom: 20
        }).addTo(mapObj.current);

        // Fix: ensure Leaflet recalculates container size after client-side navigation
        // so map tiles appear without requiring a manual refresh.
        setTimeout(() => {
          try {
            mapObj.current.invalidateSize(true);
          } catch (e) {}
        }, 200);

        // Extra attempt once the browser has painted
        requestAnimationFrame(() => {
          try {
            mapObj.current.invalidateSize();
          } catch (e) {}
        });

        // Zoom Control
        L.control.zoom({ position: 'bottomright' }).addTo(mapObj.current);

        // Zone Coloring Overlay
        L.geoJSON(indiaRegions as any, {
          style: (feature: any) => {
            const regionName = feature.properties?.name || feature.id || "";
            const cityData = crimeData.find((c) =>
              regionName.toLowerCase().includes(c.city.toLowerCase())
            );
            if (cityData) {
              return {
                fillColor: cityData.risk === "Red" ? "#FF0000" : "#FF6600",
                weight: 0,
                opacity: 1,
                color: cityData.risk === "Red" ? "#8B0000" : "#B8860B",
                fillOpacity: cityData.risk === "Red" ? 0.6 : 0.45,
              };
            }
            return {
              fillOpacity: 0,
              weight: 0,
              opacity: 0,
            };
          },
        }).addTo(mapObj.current);

        // Fetch initial location to draw marker immediately after map load
        const fetchInitialLoc = async () => {
          try {
            const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
            const newLat = pos.coords.latitude;
            const newLon = pos.coords.longitude;
            setUserLocation({ lat: newLat, lon: newLon });

            if (L && mapObj.current) {
              if (!userMarkerRef.current) {
                const userIcon = L.divIcon({
                  html: `<div style="width:24px;height:24px;background:#3B82F6;border:3px solid white;border-radius:50%;box-shadow:0 0 15px rgba(59,130,246,0.5);"></div>`,
                  className: "",
                  iconSize: [24, 24],
                });
                userMarkerRef.current = L.marker([newLat, newLon], {
                  icon: userIcon,
                  zIndexOffset: 1000,
                }).addTo(mapObj.current);
              } else {
                userMarkerRef.current.setLatLng([newLat, newLon]);
              }

              if (isAutoCenterRef.current && !routingControl) {
                mapObj.current.flyTo([newLat, newLon], 16);
              }
            }
          } catch (err) {
            console.warn("Failed initial location fetch", err);
          }
        };
        fetchInitialLoc();

      } catch (err) {
        console.error("Failed to load map scripts", err);
      }
    };

    initScripts();
  }, []);

  // Handle Map Container Resizing (Fix for Login/Logout layout shifts)
  useEffect(() => {
    if (!mapRef.current) return;
    const resizeObserver = new ResizeObserver(() => {
      if (mapObj.current) {
        try {
          mapObj.current.invalidateSize();
        } catch (e) {}
      }
    });
    resizeObserver.observe(mapRef.current);
    return () => resizeObserver.disconnect();
  }, []);

  const replayVoice = () => {
    if (instructionText) speak(instructionText);
  };

  const startNavigation = (destLat: number, destLon: number, startLat: number, startLon: number) => {
    const L = leafletRef.current;
    if (!L || !mapObj.current) return;

    if (routingControl) {
      mapObj.current.removeControl(routingControl);
    }

    const control = L.Routing.control({
      waypoints: [
        L.latLng(startLat, startLon),
        L.latLng(destLat, destLon)
      ],
      router: L.Routing.osrmv1({
        serviceUrl: 'https://routing.openstreetmap.de/routed-car/route/v1'
      }),
      routeWhileDragging: false,
      showAlternatives: false,
      position: 'topright',
      lineOptions: {
        styles: [{ color: '#3B82F6', weight: 6, opacity: 0.9 }]
      },
      createMarker: function (i: number, waypoint: any, n: number) {
        if (i === 0) return null; // user marker handles start
        const destIcon = L.divIcon({
          html: `<div style="font-size:32px; text-shadow: 0 4px 10px rgba(0,0,0,0.3);">📍</div>`,
          className: "",
          iconSize: [32, 32],
          iconAnchor: [16, 32]
        });
        return L.marker(waypoint.latLng, { icon: destIcon });
      }
    }).addTo(mapObj.current);

    setRoutingControl(control);

    setIsAutoCenter(true);
    isAutoCenterRef.current = true;

    // Voice Assistance & Bounds
    control.on('routesfound', function (e: any) {
      const routes = e.routes;
      if (routes.length > 0) {
        mapObj.current.fitBounds(L.polyline(routes[0].coordinates).getBounds(), { padding: [80, 80] });

        // Voice Navigation Trigger
        const instructions = routes[0].instructions;
        if (instructions && instructions.length > 0) {
          let msg = "Navigation started. ";
          msg += instructions[0].text.replace(/<[^>]*>?/gm, ''); // strip HTML
          if (instructions[1] && instructions[1].distance > 0) {
            msg += ". Then, " + instructions[1].text.replace(/<[^>]*>?/gm, '');
          }
          setInstructionText(msg);
          speak(msg);
        }
      }
    });
  };

  const handleSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length > 2) {
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=in&limit=5`);
        const data = await res.json();
        setSearchResults(data);
      } catch (err) { }
    } else {
      setSearchResults([]);
    }
  };

  const selectDestination = (result: any) => {
    setSearchQuery("");
    setSearchResults([]);

    // Clean name for display
    const shortName = result.display_name.split(',')[0];
    setDestName(shortName);

    const dLat = parseFloat(result.lat);
    const dLon = parseFloat(result.lon);

    if (userLocation) {
      startNavigation(dLat, dLon, userLocation.lat, userLocation.lon);
    } else {
      destLatRef.current = dLat;
      destLonRef.current = dLon;
    }
  };

  const toggleAutoCenter = () => {
    setIsAutoCenter(!isAutoCenter);
    isAutoCenterRef.current = !isAutoCenter;
    if (!isAutoCenter && userLocation && mapObj.current) {
      mapObj.current.flyTo([userLocation.lat, userLocation.lon], 16);
    }
  };

  const stopNavigation = () => {
    if (routingControl && mapObj.current) {
      mapObj.current.removeControl(routingControl);
      setRoutingControl(null);
      setDestName("");
      setInstructionText("");
    }
  };

  const swapLocations = () => {
    // Visual effect only for swapping, since starting point is always GPS for now
    alert("Swapping is disabled in GPS tracking mode.");
  };

  return (
    <div className="h-screen w-full flex flex-col bg-white overflow-hidden relative pt-[72px]">
      <Navbar />

      {/* Back Button */}
      <div className="absolute top-[88px] right-4 z-[1000]">
        <button
          onClick={() => router.push("/crime-zones")}
          className="bg-white hover:bg-zinc-100 text-black p-3 rounded-full shadow-lg shadow-black/10 transition-all active:scale-95 border border-zinc-200"
          title="Back to Dashboard"
        >
          ✕
        </button>
      </div>

      {/* Custom Google Maps Style UI Overlay */}
      <div className="absolute top-[88px] left-4 z-[1000] w-[380px] max-w-[calc(100vw-80px)] bg-white rounded-2xl shadow-xl flex flex-col pointer-events-auto border border-zinc-200">
        <div className="flex p-4 gap-3 relative">

          {/* Icons column */}
          <div className="flex flex-col items-center justify-between py-3">
            <div className="w-3.5 h-3.5 rounded-full border-[3px] border-blue-500"></div>
            <div className="flex flex-col gap-[3px] py-1">
              <div className="w-1 h-1 bg-zinc-300 rounded-full"></div>
              <div className="w-1 h-1 bg-zinc-300 rounded-full"></div>
              <div className="w-1 h-1 bg-zinc-300 rounded-full"></div>
            </div>
            <div className="text-red-500 text-lg leading-none">📍</div>
          </div>

          {/* Inputs column */}
          <div className="flex-1 flex flex-col gap-3">
            <input
              type="text"
              readOnly
              value="Your location"
              className="w-full bg-zinc-100 px-4 py-2.5 rounded-xl text-sm font-medium outline-none text-zinc-600 border border-transparent focus:border-zinc-300"
            />
            <input
              type="text"
              placeholder="Choose destination..."
              value={destName || searchQuery}
              onChange={(e) => { setDestName(""); handleSearch(e.target.value); }}
              className="w-full bg-white px-4 py-2.5 rounded-xl text-sm font-medium outline-none border border-zinc-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all placeholder:text-zinc-400 text-black shadow-sm"
            />
          </div>

          {/* Swap button */}
          <div className="flex items-center justify-center pl-2">
            <button onClick={swapLocations} className="text-zinc-500 hover:bg-zinc-100 p-2 rounded-full transition-colors">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="16 3 21 3 21 8"></polyline>
                <line x1="4" y1="14" x2="21" y2="3"></line>
                <polyline points="8 21 3 21 3 16"></polyline>
                <line x1="20" y1="10" x2="3" y2="21"></line>
              </svg>
            </button>
          </div>
        </div>

        {/* Live Search Results Dropdown */}
        {searchResults.length > 0 && (
          <div className="border-t border-zinc-100 max-h-[40vh] overflow-y-auto pb-2">
            {searchResults.map((res, i) => (
              <button
                key={i}
                onClick={() => selectDestination(res)}
                className="w-full text-left px-5 py-3.5 hover:bg-zinc-50 border-b border-zinc-50 flex items-center gap-4 transition-colors group"
              >
                <div className="bg-zinc-100 p-2 rounded-full group-hover:bg-blue-100 group-hover:text-blue-600 transition-colors">
                  📍
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-bold text-zinc-800 line-clamp-1">{res.display_name.split(',')[0]}</span>
                  <span className="text-xs text-zinc-500 line-clamp-1 mt-0.5">{res.display_name.split(',').slice(1).join(',')}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Map Actions */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-[1000] flex gap-3">
        {routingControl && (
          <>
            <button
              onClick={stopNavigation}
              className="bg-white hover:bg-zinc-50 text-red-600 border border-zinc-200 px-6 py-3.5 rounded-full font-bold shadow-lg shadow-black/5 transition-all active:scale-95 flex items-center gap-2"
            >
              ❌ Stop
            </button>
            <button
              onClick={replayVoice}
              className="bg-white hover:bg-zinc-50 text-blue-600 border border-zinc-200 px-6 py-3.5 rounded-full font-bold shadow-lg shadow-black/5 transition-all active:scale-95 flex items-center gap-2"
            >
              🔊 Voice
            </button>
          </>
        )}
        <button
          onClick={toggleAutoCenter}
          className={`px-6 py-3.5 rounded-full font-bold shadow-lg transition-all active:scale-95 flex items-center gap-2 ${isAutoCenter
              ? 'bg-blue-600 text-white shadow-blue-600/30'
              : 'bg-white text-zinc-700 border border-zinc-200 shadow-black/5'
            }`}
        >
          {isAutoCenter ? '🎯 Recenter' : '⛶ Center Map'}
        </button>
      </div>

      {/* Full Screen Map */}
      <div ref={mapRef} className="w-full flex-1 z-0" />
    </div>
  );
}
