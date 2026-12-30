import React, { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import RNMapView, { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from "react-native-maps";

/**
 * Native map wrapper (#10):
 * - forwards ref methods (animateToRegion, fitToCoordinates, ...)
 * - keeps initialRegion uncontrolled so users can freely pan/zoom
 * - smoothly animates whenever the `region` prop changes
 */
const MapViewCompat = forwardRef(function MapViewCompat({ region, initialRegion, children, ...rest }, ref) {
  const innerRef = useRef(null);
  const lastKeyRef = useRef("");

  useImperativeHandle(
    ref,
    () => ({
      animateToRegion: (r, duration = 350) => {
        if (innerRef.current && innerRef.current.animateToRegion) {
          innerRef.current.animateToRegion(r, duration);
        }
      },
      fitToCoordinates: (coords, opts) => {
        if (innerRef.current && innerRef.current.fitToCoordinates) {
          innerRef.current.fitToCoordinates(coords, opts);
        }
      },
      getMapRef: () => innerRef.current,
    }),
    []
  );

  const regionKey = region
    ? [region.latitude, region.longitude, region.latitudeDelta, region.longitudeDelta]
      .map((n) => Number(n || 0).toFixed(5))
      .join(",")
    : "";

  useEffect(() => {
    if (!regionKey || !region) return;
    if (lastKeyRef.current === regionKey) return;
    lastKeyRef.current = regionKey;
    if (innerRef.current && innerRef.current.animateToRegion) {
      innerRef.current.animateToRegion(region, 350);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionKey]);

  return (
    <RNMapView ref={innerRef} initialRegion={initialRegion || region} {...rest}>
      {children}
    </RNMapView>
  );
});

export { Marker, Polyline, PROVIDER_DEFAULT, PROVIDER_GOOGLE };
export default MapViewCompat;
