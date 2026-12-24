// The town shown when the page first opens.
const DEFAULT_PLACE = { name: "Chesterfield", admin1: "England", latitude: 53.235, longitude: -1.421 };

// Weather codes used by Open-Meteo (from its documentation).
const WEATHER_CODES = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
  45: "Fog", 48: "Freezing fog",
  51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
  56: "Light freezing drizzle", 57: "Freezing drizzle",
  61: "Light rain", 63: "Rain", 65: "Heavy rain",
  66: "Light freezing rain", 67: "Heavy freezing rain",
  71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
  80: "Light showers", 81: "Showers", 82: "Violent showers",
  85: "Light snow showers", 86: "Heavy snow showers",
  95: "Thunderstorm", 96: "Thunderstorm with hail", 97: "Heavy thunderstorm",
  99: "Thunderstorm with heavy hail"
};

const $ = (id) => document.getElementById(id);

// Counts requests, so a slow, older reply cannot overwrite a newer one.
let latestRequest = 0;

function describe(code) {
  return WEATHER_CODES[code] ?? "Unknown conditions";
}

// Satellite background: a still NASA picture of the ground with the latest
// EUMETSAT infrared cloud picture laid over it.
const GROUND_URL = "https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi";
const CLOUD_URL = "https://view.eumetsat.int/geoserver/ows";
let mapCentre = DEFAULT_PLACE;

// The box of map to request, in the "Web Mercator" units both services accept.
function mapBox(place, aspect) {
  const radius = 6378137;
  const x = radius * place.longitude * Math.PI / 180;
  const y = radius * Math.log(Math.tan(Math.PI / 4 + place.latitude * Math.PI / 360));
  const halfHeight = 700000;
  const halfWidth = halfHeight * aspect;
  return [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight].join(",");
}

function mapUrl(base, layer, place) {
  const aspect = window.innerWidth / window.innerHeight;
  const params = new URLSearchParams({
    service: "WMS", version: "1.3.0", request: "GetMap", layers: layer, styles: "",
    crs: "EPSG:3857", bbox: mapBox(place, aspect), format: "image/jpeg",
    width: Math.round(aspect >= 1 ? 1200 : 1200 * aspect),
    height: Math.round(aspect >= 1 ? 1200 / aspect : 1200)
  });
  return `${base}?${params}`;
}

function showMap(place) {
  mapCentre = place;
  const ground = $("ground");
  const clouds = $("clouds");
  ground.hidden = clouds.hidden = true;
  $("cloud-status").textContent = "";
  ground.src = mapUrl(GROUND_URL, "BlueMarble_ShadedRelief_Bathymetry", place);
  // The extra "t" value makes the browser fetch a fresh cloud picture every 10 minutes.
  clouds.src = `${mapUrl(CLOUD_URL, "mtg_fd:ir105_hrfi", place)}&t=${Math.floor(Date.now() / 600000)}`;
}

for (const id of ["ground", "clouds"]) {
  $(id).addEventListener("load", () => { $(id).hidden = false; });
  $(id).addEventListener("error", () => {
    $(id).hidden = true;
    $("cloud-status").textContent = "Part of the satellite background could not be loaded.";
  });
}
setInterval(() => showMap(mapCentre), 600000);
$("year").textContent = new Date().getFullYear();

// Shows a dash if the service has no value.
function whole(value) {
  return value === null || value === undefined ? "–" : Math.round(value);
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response.json();
}

function placeLabel(place) {
  return [place.name, place.admin2, place.admin1, place.country]
    .filter((part, i, all) => part && all.indexOf(part) === i)
    .join(", ");
}

async function showWeather(place) {
  const request = ++latestRequest;
  showMap(place);
  $("matches").hidden = true;
  $("weather").hidden = true;
  $("location").textContent = $("position").textContent = "–";
  $("status").textContent = "Loading…";

  const params = new URLSearchParams({
    latitude: place.latitude,
    longitude: place.longitude,
    current: "temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max",
    wind_speed_unit: "mph",
    timezone: "auto"
  });

  try {
    const data = await getJson(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (request !== latestRequest) return;
    render(place, data);
    $("status").textContent = "";
  } catch (error) {
    if (request !== latestRequest) return;
    console.error(error);
    $("status").textContent = "Sorry, the weather could not be loaded. Check your connection and try again.";
  }
}

function render(place, data) {
  const now = data.current;
  const days = data.daily;

  $("location").textContent = placeLabel(place);
  $("position").textContent =
    `${Math.abs(place.latitude).toFixed(2)}°${place.latitude >= 0 ? "N" : "S"} ` +
    `${Math.abs(place.longitude).toFixed(2)}°${place.longitude >= 0 ? "E" : "W"}`;
  $("temperature").textContent = `${whole(now.temperature_2m)}°C`;
  $("feels").textContent = `${whole(now.apparent_temperature)}°C`;
  $("description").textContent = describe(now.weather_code);
  $("wind").textContent = `${whole(now.wind_speed_10m)} mph`;
  $("chance").textContent = `${whole(days.precipitation_probability_max[0])}%`;
  $("amount").textContent = `${now.precipitation} mm`;
  $("updated").textContent = now.time.slice(11);

  $("forecast").replaceChildren(...days.time.map((date, i) => {
    const item = document.createElement("li");
    const day = new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
      weekday: "long", day: "numeric", month: "short"
    });
    const title = document.createElement("strong");
    title.textContent = `${day}: ${describe(days.weather_code[i])}`;
    const detail = document.createElement("span");
    detail.textContent =
      `High ${whole(days.temperature_2m_max[i])}°C, low ${whole(days.temperature_2m_min[i])}°C · ` +
      `Rain chance ${whole(days.precipitation_probability_max[i])}% · ` +
      `Wind up to ${whole(days.wind_speed_10m_max[i])} mph`;
    item.append(title, detail);
    return item;
  }));

  $("weather").hidden = false;
}

async function search(name) {
  const request = ++latestRequest;
  $("matches").hidden = true;
  $("weather").hidden = true;
  $("status").textContent = "Searching…";

  const params = new URLSearchParams({ name, count: 5, language: "en" });

  try {
    const data = await getJson(`https://geocoding-api.open-meteo.com/v1/search?${params}`);
    if (request !== latestRequest) return;
    const results = data.results ?? [];

    if (results.length === 0) {
      $("status").textContent = `No place found called "${name}". Check the spelling.`;
    } else if (results.length === 1) {
      showWeather(results[0]);
    } else {
      $("status").textContent = "Which one did you mean?";
      $("matches").replaceChildren(...results.map((place) => {
        const item = document.createElement("li");
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = placeLabel(place);
        button.addEventListener("click", () => showWeather(place));
        item.append(button);
        return item;
      }));
      $("matches").hidden = false;
    }
  } catch (error) {
    if (request !== latestRequest) return;
    console.error(error);
    $("status").textContent = "Sorry, the search did not work. Check your connection and try again.";
  }
}

$("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const name = $("place").value.trim();
  if (name.length >= 2) search(name);
});

// Show Chesterfield straight away, then switch to your location if you allow it
// and have not searched for somewhere else in the meantime.
showWeather(DEFAULT_PLACE);
navigator.geolocation?.getCurrentPosition(({ coords }) => {
  if (latestRequest !== 1) return;
  // Rounded to about 1 km, so your exact position is not sent anywhere.
  showWeather({
    name: "Your location",
    latitude: Number(coords.latitude.toFixed(2)),
    longitude: Number(coords.longitude.toFixed(2))
  });
}, (error) => console.info("Location not available:", error.message), { timeout: 10000 });
