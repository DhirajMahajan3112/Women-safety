// Base fallback for tools that don't resolve platform extensions.
// Metro/bundlers will prefer .web.js or .native.js when available.
import MapView, { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from "./MapViewCompat.native";

export { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE };
export default MapView;
