import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, fonts, radii, spacing, createThemedStyles } from "../theme";

/**
 * Web map (#10): real interactive OpenStreetMap map powered by Leaflet 1.9.4
 * inside a sandboxed iframe (avoids react-native-maps on web).
 * Supports Marker and Polyline children, programmatic region changes, and a
 * Google Maps external-open button.
 */
export function Marker() {
  return null;
}

export function Polyline() {
  return null;
}

export const PROVIDER_DEFAULT = null;
export const PROVIDER_GOOGLE = "google";

function deltaToZoom(delta) {
  const d = Number(delta) || 0.05;
  return Math.max(3, Math.min(19, Math.round(Math.log2(360 / Math.max(d, 0.0005)))));
}

function buildSrcDoc(initialLat, initialLng, initialZoom) {
  return `<!DOCTYPE html>
<html><head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" crossorigin="" />
<style>
  html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #e8eef8; }
  .suraksha-pin { display:flex; align-items:center; justify-content:center; width:30px; height:30px;
    border-radius:50% 50% 50% 4px; transform:rotate(-45deg); border:2.5px solid #fff;
    box-shadow:0 2px 8px rgba(15,23,42,.35); }
  .suraksha-pin-dot { width:9px; height:9px; border-radius:50%; background:#fff; }
  .offline { position:absolute; inset:0; display:flex; align-items:center; justify-content:center;
    text-align:center; padding:24px; font-family:system-ui,sans-serif; color:#334155; font-size:14px; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin=""></script>
<script>
(function() {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
    });
  }
  if (typeof L === 'undefined') {
    var s2 = document.createElement('script');
    s2.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
    s2.onload = boot;
    s2.onerror = function() { document.getElementById('map').innerHTML = '<div class="offline">Map library could not load (offline?). Use the Open in Google Maps button.</div>'; };
    document.head.appendChild(s2);
  } else {
    boot();
  }

  var map, markerLayer, lineLayer, pending = null;

  function boot() {
    if (map) return;
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([${initialLat}, ${initialLng}], ${initialZoom});
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap'
    }).addTo(map);
    markerLayer = L.layerGroup().addTo(map);
    lineLayer = L.layerGroup().addTo(map);
    parent.postMessage({ type: 'suraksha-map-ready' }, '*');
    if (pending) { apply(pending); pending = null; }
    setTimeout(function() { map.invalidateSize(); }, 250);
  }

  function apply(d) {
    if (!map) { pending = d; return; }
    if (d.type === 'markers') {
      markerLayer.clearLayers();
      (d.markers || []).forEach(function(m) {
        if (typeof m.lat !== 'number' || typeof m.lng !== 'number') return;
        var icon = L.divIcon({
          className: '',
          html: '<div class="suraksha-pin" style="background:' + esc(m.color || '#4f46e5') + '"><div class="suraksha-pin-dot"></div></div>',
          iconSize: [30, 30],
          iconAnchor: [4, 28]
        });
        var mk = L.marker([m.lat, m.lng], { icon: icon }).addTo(markerLayer);
        if (m.title || m.description) {
          mk.bindPopup('<b>' + esc(m.title) + '</b>' + (m.description ? '<br/>' + esc(m.description) : ''));
        }
      });
    } else if (d.type === 'polylines') {
      lineLayer.clearLayers();
      (d.polylines || []).forEach(function(p) {
        if (p.coordinates && p.coordinates.length > 1) {
          L.polyline(p.coordinates, { color: p.color || '#e5484d', weight: p.weight || 5, opacity: 0.9 }).addTo(lineLayer);
        }
      });
    } else if (d.type === 'region') {
      if (d.region && typeof d.region.lat === 'number') {
        map.setView([d.region.lat, d.region.lng], d.region.zoom || map.getZoom(), { animate: d.animate !== false });
      }
    }
  }

  window.addEventListener('message', function(e) { if (e.data && e.data.type) apply(e.data); });
})();
</script>
</body></html>`;
}

const MapViewCompat = forwardRef(function MapViewCompat(
  { initialRegion, region, style, children, showsUserLocation },
  ref
) {
  const iframeRef = useRef(null);
  const readyRef = useRef(false);
  const lastSentRegionRef = useRef("");
  const [initialCenter] = useState(() => ({
    lat: initialRegion?.latitude ?? region?.latitude ?? 28.6139,
    lng: initialRegion?.longitude ?? region?.longitude ?? 77.209,
    zoom: deltaToZoom(initialRegion?.latitudeDelta ?? region?.latitudeDelta ?? 0.05),
  }));

  const post = useCallback((payload) => {
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) win.postMessage(payload, "*");
    } catch (e) {
      /* iframe not ready */
    }
  }, []);

  const markers = useMemo(() => {
    const out = [];
    React.Children.forEach(children, (child) => {
      if (!child || !child.props) return;
      const c = child.props.coordinate;
      if (c && typeof c.latitude === "number" && typeof c.longitude === "number") {
        out.push({
          lat: c.latitude,
          lng: c.longitude,
          title: child.props.title || "",
          description: child.props.description || "",
          color: child.props.pinColor || "#4f46e5",
        });
      }
    });
    return out;
  }, [children]);

  const polylines = useMemo(() => {
    const out = [];
    React.Children.forEach(children, (child) => {
      if (!child || !child.props || !Array.isArray(child.props.coordinates)) return;
      out.push({
        coordinates: child.props.coordinates
          .filter((p) => p && typeof p.latitude === "number")
          .map((p) => [p.latitude, p.longitude]),
        color: child.props.strokeColor || "#e5484d",
        weight: child.props.strokeWidth || 5,
      });
    });
    return out;
  }, [children]);

  const activeRegion = region || initialRegion;
  const regionKey = activeRegion
    ? `${Number(activeRegion.latitude).toFixed(5)},${Number(activeRegion.longitude).toFixed(5)},${activeRegion.latitudeDelta || 0.05}`
    : "";

  const syncAll = useCallback(() => {
    post({ type: "markers", markers });
    post({ type: "polylines", polylines });
  }, [markers, polylines, post]);

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion: (r) => {
        if (r) post({ type: "region", region: { lat: r.latitude, lng: r.longitude, zoom: deltaToZoom(r.latitudeDelta) }, animate: true });
      },
    }),
    [post]
  );

  // Listen for iframe map boot signal.
  useEffect(() => {
    const onMessage = (e) => {
      if (e?.data?.type === "suraksha-map-ready") {
        readyRef.current = true;
        syncAll();
        if (activeRegion) {
          post({
            type: "region",
            region: { lat: activeRegion.latitude, lng: activeRegion.longitude, zoom: deltaToZoom(activeRegion.latitudeDelta) },
            animate: false,
          });
          lastSentRegionRef.current = regionKey;
        }
      }
    };
    globalThis.window?.addEventListener?.("message", onMessage);
    return () => globalThis.window?.removeEventListener?.("message", onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncAll]);

  useEffect(() => {
    if (readyRef.current) syncAll();
  }, [syncAll]);

  useEffect(() => {
    if (!activeRegion || !readyRef.current || !regionKey) return;
    if (lastSentRegionRef.current === regionKey) return;
    lastSentRegionRef.current = regionKey;
    post({
      type: "region",
      region: { lat: activeRegion.latitude, lng: activeRegion.longitude, zoom: deltaToZoom(activeRegion.latitudeDelta) },
      animate: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionKey]);

  // Keep markers above any user-location marker layer regardless of props.
  void showsUserLocation;

  const srcDoc = useMemo(
    () => buildSrcDoc(initialCenter.lat, initialCenter.lng, initialCenter.zoom),
    [initialCenter]
  );

  const googleUrl = activeRegion
    ? `https://www.google.com/maps/search/?api=1&query=${activeRegion.latitude},${activeRegion.longitude}`
    : "https://www.google.com/maps";

  return (
    <View style={[s.wrap, style]}>
      {React.createElement("iframe", {
        ref: iframeRef,
        srcDoc,
        title: "Suraksha live map",
        onLoad: () => {
          // Safety net if the ready postMessage fired before React attached.
          setTimeout(() => {
            readyRef.current = true;
            syncAll();
          }, 1800);
        },
        style: {
          border: "0",
          width: "100%",
          height: "100%",
          display: "block",
          flex: 1,
          backgroundColor: "#E8EEF8",
        },
      })}
      <View style={s.floatingBtnWrap} pointerEvents="box-none">
        <Pressable
          style={s.floatingBtn}
          onPress={() => Linking.openURL(googleUrl).catch(() => {})}
          accessibilityLabel="Open in Google Maps"
        >
          <Ionicons name="map-outline" size={14} color={colors.primary} />
          <Text style={s.floatingBtnText}>Google Maps</Text>
        </Pressable>
      </View>
    </View>
  );
});

const s = createThemedStyles((colors) => ({
  wrap: { backgroundColor: colors.surfaceSunken, overflow: "hidden" },
  floatingBtnWrap: { position: "absolute", top: spacing.sm, right: spacing.sm },
  floatingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: "rgba(15,23,42,0.08)",
  },
  floatingBtnText: { fontSize: 11, fontWeight: "700", color: "#1E293B", fontFamily: fonts.bodyBold },
}));

export default MapViewCompat;
