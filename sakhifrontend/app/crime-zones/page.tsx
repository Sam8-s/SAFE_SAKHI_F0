"use client";

import { useState, useEffect, useRef, useCallback } from "react";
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

const MAX_RESULTS = 3;

const PLACE_TYPES = [
  {
    key: "metro",
    label: "Metro Station",
    icon: "🚇",
    color: "#3B82F6",
    radius: 3000,
    filter: (tags: any) => {
      if (!tags) return false;
      return (
        tags.railway === "station" &&
        (tags.station === "subway" ||
          tags.subway === "yes" ||
          (tags.name || "").toLowerCase().includes("metro"))
      );
    },
  },
  {
    key: "bus",
    label: "Bus Stop",
    icon: "🚌",
    color: "#F59E0B",
    radius: 2000,
    filter: (tags: any) => tags?.highway === "bus_stop",
  },
  {
    key: "police",
    label: "Police Station",
    icon: "👮",
    color: "#EF4444",
    radius: 5000,
    filter: (tags: any) => tags?.amenity === "police",
  },
  {
    key: "hospital",
    label: "Hospital",
    icon: "🏥",
    color: "#10B981",
    radius: 5000,
    filter: (tags: any) =>
      tags?.amenity === "hospital" || tags?.amenity === "clinic",
  },
];

interface NearbyPlace {
  name: string;
  lat: number;
  lon: number;
  distance: number;
  label: string;
  icon: string;
  color: string;
  key: string;
}

function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δφ = ((lat2 - lat1) * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;

  const a =
    Math.sin(Δφ / 2) ** 2 +
    Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;

  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function speak(text: string) {
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = "en-IN";
  speech.rate = 1;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(speech);
}

function playAlarm() {
  const audio = new Audio(
    "https://actions.google.com/sounds/v1/alarms/alarm_clock.ogg"
  );
  audio.volume = 1;
  audio.play();
  setTimeout(() => {
    audio.pause();
  }, 5000);
}

const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function buildOverpassQuery(lat: number, lon: number) {
  return `[out:json][timeout:25];
(
node["railway"="station"](around:3000,${lat},${lon});
node["highway"="bus_stop"](around:2000,${lat},${lon});
node["amenity"="police"](around:5000,${lat},${lon});
node["amenity"="hospital"](around:5000,${lat},${lon});
node["amenity"="clinic"](around:5000,${lat},${lon});
);
out;`;
}

async function fetchOverpass(lat: number, lon: number) {
  const query = buildOverpassQuery(lat, lon);
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const res = await fetch(mirror, {
        method: "POST",
        body: query,
      });
      if (!res.ok) continue;
      return await res.json();
    } catch { }
  }
  throw new Error("Overpass failed");
}

export default function CrimeZonesPage() {
  const router = useRouter();
  const [selectedCity, setSelectedCity] = useState("");
  const [nearestPlaces, setNearestPlaces] = useState<NearbyPlace[]>([]);
  const [userLocation, setUserLocation] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [dangerAlert, setDangerAlert] = useState(false);
  const [dangerMessage, setDangerMessage] = useState("");

  const mapRef = useRef<any>(null);
  const mapObj = useRef<any>(null);
  const leafletRef = useRef<any>(null);

  // 1. Fetch User Location and Auto-Load Nearby Places
  useEffect(() => {
    const initLocation = async () => {
      try {
        try {
          await Geolocation.requestPermissions();
        } catch (permErr) {
          console.warn("requestPermissions failed or not supported, proceeding anyway", permErr);
        }
        
        const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setUserLocation({ lat, lon });

        setLoading(true);
        try {
          const data = await fetchOverpass(lat, lon);
          if (data && data.elements) {
            const grouped: Record<string, NearbyPlace[]> = { metro: [], bus: [], police: [], hospital: [] };

            for (const el of data.elements) {
              if (!el.lat || !el.lon) continue;
              for (const type of PLACE_TYPES) {
                if (!type.filter(el.tags)) continue;
                const distance = haversine(lat, lon, el.lat, el.lon);
                if (distance > type.radius * 2) continue;
                grouped[type.key].push({
                  name: el.tags?.name || type.label,
                  lat: el.lat,
                  lon: el.lon,
                  distance,
                  label: type.label,
                  icon: type.icon,
                  color: type.color,
                  key: type.key,
                });
                break;
              }
            }

            const finalPlaces: NearbyPlace[] = [];
            for (const key of Object.keys(grouped)) {
              const sorted = grouped[key].sort((a, b) => a.distance - b.distance);
              finalPlaces.push(...sorted.slice(0, MAX_RESULTS));
            }
            setNearestPlaces(finalPlaces);
          }
        } catch (err) {
          console.error("Overpass API Error:", err);
        }
        setLoading(false);
      } catch (err) {
        console.warn("Location access denied or error:", err);
      }
    };
    initLocation();
  }, []);

  // 2. Initialize Map and Zones
  useEffect(() => {
    if (document.getElementById("leaflet-css")) return;

    const link = document.createElement("link");
    link.id = "leaflet-css";
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";

    script.onload = () => {
      leafletRef.current = (window as any).L;

      const L = leafletRef.current;
      if (!L || mapObj.current) return;

      mapObj.current = L.map(mapRef.current).setView([22.5937, 78.9629], 5);

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap",
      }).addTo(mapObj.current);

      // Ensure Leaflet recalculates container size after client-side navigation
      // so the map renders correctly without a manual refresh.
      setTimeout(() => {
        try {
          mapObj.current.invalidateSize(true);
        } catch (e) {}
      }, 200);

      // Extra attempt on next paint
      requestAnimationFrame(() => {
        try {
          mapObj.current.invalidateSize();
        } catch (e) {}
      });

      mapObj.current.on('click', () => {
        router.push("/navigation");
      });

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
              fillOpacity: cityData.risk === "Red" ? 0.8 : 0.65,
            };
          }
          return {
            fillOpacity: 0,
            weight: 0,
            opacity: 0,
          };
        },
      }).addTo(mapObj.current);
    };

    document.body.appendChild(script);
  }, []);

  // 2.5 Handle Map Container Resizing (Fix for Login/Logout layout shifts)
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

  // 3. Draw Markers when nearestPlaces or Map changes
  useEffect(() => {
    if (!mapObj.current || !leafletRef.current || !userLocation) return;
    const L = leafletRef.current;

    // Clear previous markers
    mapObj.current.eachLayer((layer: any) => {
      if (layer instanceof L.Marker) {
        mapObj.current.removeLayer(layer);
      }
    });

    const userIcon = L.divIcon({
      html: `<div style="width:28px;height:28px;background:#2563EB;border:4px solid white;border-radius:50%;box-shadow:0 0 25px #2563EB;"></div>`,
      className: "",
      iconSize: [28, 28],
    });

    L.marker([userLocation.lat, userLocation.lon], { icon: userIcon })
      .addTo(mapObj.current)
      .bindPopup("📍 YOU ARE HERE");

    nearestPlaces.forEach(place => {
      const placeIcon = L.divIcon({
        html: `<div style="font-size:24px; background:white; border-radius:50%; width:36px; height:36px; display:flex; align-items:center; justify-content:center; box-shadow:0 4px 10px rgba(0,0,0,0.3); border:2px solid ${place.color};">${place.icon}</div>`,
        className: "",
        iconSize: [36, 36]
      });
      L.marker([place.lat, place.lon], { icon: placeIcon })
        .addTo(mapObj.current)
        .bindPopup(`<b>${place.name}</b><br/>${(place.distance / 1000).toFixed(1)} km away`);
    });

    if (nearestPlaces.length > 0) {
      const group = new L.featureGroup();
      mapObj.current.eachLayer((layer: any) => {
        if (layer instanceof L.Marker) group.addLayer(layer);
      });
      mapObj.current.fitBounds(group.getBounds().pad(0.2));
    }
  }, [nearestPlaces, userLocation]);

  const autoDangerAlert = async () => {
    if (!userLocation) return;
    try {
      const savedContacts = JSON.parse(localStorage.getItem("emergency_contacts") || "[]");
      const contactNumbers = savedContacts.length > 0
        ? savedContacts.map((c: any) => c.phone)
        : ["+919876543210"];

      const liveLocationLink = `https://www.google.com/maps?q=${userLocation.lat},${userLocation.lon}`;
      const emergencyMessage = `🚨 EMERGENCY ALERT 🚨\n\nI may be in danger.\n\n📍 Live Location:\n${liveLocationLink}`;
      await fetch("http://localhost:5000/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contacts: contactNumbers,
          message: emergencyMessage,
        }),
      });
    } catch (err) {
      console.log(err);
    }
  };

  const shareLiveLocation = async () => {
    if (!userLocation) {
      alert("Current location not available");
      return;
    }
    try {
      const savedContacts = JSON.parse(localStorage.getItem("emergency_contacts") || "[]");
      const contactNumbers = savedContacts.length > 0
        ? savedContacts.map((c: any) => c.phone)
        : ["+919876543210"];

      const liveLocationLink = `https://www.google.com/maps?q=${userLocation.lat},${userLocation.lon}`;
      const emergencyMessage = `🚨 EMERGENCY ALERT 🚨\n\nI may be in danger.\n\n📍 Live Location:\n${liveLocationLink}`;
      if (navigator.share) {
        navigator.share({ title: "Emergency Alert", text: emergencyMessage });
      }
      const response = await fetch("http://localhost:5000/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contacts: contactNumbers,
          message: emergencyMessage,
        }),
      });
      const data = await response.json();
      if (data.success) {
        alert("🚨 Emergency alerts sent successfully");
      } else {
        alert("❌ Failed to send alerts");
      }
    } catch (error) {
      console.log(error);
    }
  };

  const activateSOS = () => {
    playAlarm();
    speak("Emergency SOS activated. Stay safe.");
    if (navigator.vibrate) {
      navigator.vibrate([500, 300, 500]);
    }
    setDangerAlert(true);
    setDangerMessage("🚨 EMERGENCY MODE ACTIVATED 🚨");
    autoDangerAlert();
    setTimeout(() => {
      setDangerAlert(false);
    }, 10000);
  };

  const navigateToPlace = (place: NearbyPlace) => {
    router.push(`/navigation?lat=${place.lat}&lon=${place.lon}&name=${encodeURIComponent(place.name)}`);
  };

  const openCity = useCallback(
    async (cityName: string) => {
      if (!userLocation) {
        alert("Please enable location access in your browser to interact with cities.");
        return;
      }
      if (!leafletRef.current) return;

      setSelectedCity(cityName);

      const cityData = crimeData.find((c) => c.city === cityName);
      if (cityData?.risk === "Red") {
        setDangerAlert(true);
        setDangerMessage(`🚨 HIGH RISK AREA DETECTED IN ${cityName.toUpperCase()}`);
        speak(`Warning. You are entering a high risk area in ${cityName}`);
        playAlarm();
        autoDangerAlert();
        setTimeout(() => setDangerAlert(false), 10000);
      }

      if (mapObj.current) {
        mapObj.current.flyTo([userLocation.lat, userLocation.lon], 13, { animate: true, duration: 1.5 });
      }
    },
    [userLocation]
  );

  // ... existing code ...

  return (
    <div className="min-h-screen bg-black text-white pb-20 pt-[72px]">
        <Navbar />

        {dangerAlert && (
          <div className="fixed inset-0 z-[9999] bg-red-700/90 flex items-center justify-center">
            <div className="text-center px-6">
              <div className="text-8xl animate-bounce">🚨</div>
              <h1 className="text-5xl font-black mt-6 animate-pulse">{dangerMessage}</h1>
              <button
                onClick={() => setDangerAlert(false)}
                className="mt-10 bg-white text-black px-8 py-4 rounded-2xl font-bold"
              >
                CLOSE ALERT
              </button>
            </div>
          </div>
        )}

        <div className="sticky top-[72px] z-40 bg-zinc-950 border-b border-zinc-800 p-4 flex justify-between items-center">
          <div>
            <h1 className="text-3xl font-black">Smart Crime Safety Map</h1>
            <p className="text-zinc-400 text-sm mt-1">AI Powered Women Safety System</p>
          </div>
          <button
            onClick={activateSOS}
            className="bg-red-600 hover:bg-red-500 px-6 py-3 rounded-2xl font-black shadow-lg shadow-red-600/20"
          >
            🚨 SOS
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {crimeData.map((city) => (
            <button
              key={city.city}
              onClick={() => openCity(city.city)}
              className="bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-3xl p-5 text-left transition-all hover:scale-[1.02]"
            >
              <div className="flex justify-between items-center">
                <h2 className="font-bold text-xl">{city.city}</h2>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${city.risk === "Red"
                      ? "bg-red-500/20 text-red-400"
                      : "bg-orange-500/20 text-orange-400"
                    }`}
                >
                  {city.risk}
                </span>
              </div>
              <p className="text-zinc-400 mt-3">Total Crimes: {city.total}</p>
              <p className="text-zinc-400">Safety Score: {city.score}</p>
            </button>
          ))}
        </div>

        <div className="px-6 mb-8">
          <div
            ref={mapRef}
            className="w-full h-[500px] rounded-3xl overflow-hidden border border-zinc-800 shadow-2xl cursor-pointer"
          />
        </div>

        {loading && (
          <div className="text-center py-8 text-blue-400 animate-pulse font-bold">
            Searching nearby safety points...
          </div>
        )}

        {!loading && nearestPlaces.length > 0 && (
          <div className="px-6">
            <h2 className="text-2xl font-bold mb-6">Nearby Safety Points Around You</h2>
            <div className="flex flex-wrap gap-4">
              {nearestPlaces.map((place, i) => (
                <div
                  key={i}
                  className="rounded-xl bg-[#1a1a1a] p-4 w-full md:w-[280px]"
                >
                  <div className="flex items-center gap-3 mb-4">
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center text-xl bg-[#2a2a35]"
                    >
                      {place.icon}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white leading-tight">{place.name}</h3>
                      <p className="text-zinc-400 text-xs mt-0.5">{place.label}</p>
                    </div>
                  </div>

                  <div className="mb-3">
                    <h2 className="text-sm font-bold" style={{ color: place.color }}>
                      {(place.distance / 1000).toFixed(2)} km
                    </h2>
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => navigateToPlace(place)}
                      className="w-full bg-white hover:bg-zinc-200 text-black py-2.5 rounded-lg font-bold text-sm transition-colors"
                    >
                      Get Directions
                    </button>
                    <button
                      onClick={() => {
                        if (!userLocation) return;
                        const liveLocationLink = `https://www.google.com/maps?q=${userLocation.lat},${userLocation.lon}`;
                        const emergencyMessage = encodeURIComponent(`🚨 EMERGENCY ALERT 🚨\n\nI may be in danger.\n\n📍 Live Location:\n${liveLocationLink}`);
                        window.open(`https://wa.me/?text=${emergencyMessage}`, '_blank');
                        shareLiveLocation();
                      }}
                      className="w-full bg-[#1e1e1e] border border-[#25D366] hover:bg-[#25D366] text-[#25D366] hover:text-white py-2.5 rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-2"
                    >
                      Share via WhatsApp
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
}
