import { Pressable, Text as NativeText, View } from 'react-native';
import type { FreeSpaceBand, GeoPoint, NearbySite } from '@5osh-hatgebak/shared-client/map/driver-map-api';
import { fonts, labeller, radius, space, Text, useLanguage, useTheme, type Palette } from '../../ui';

/** The map is wider than tall by this much; the vertical offsets are stretched by it so distances stay true. */
const ASPECT = 1.5;
const REACH = 43;
const RINGS = [1 / 3, 2 / 3, 1];

export function bandColor(theme: Palette, band: FreeSpaceBand): string {
  return { free: theme.success, few: theme.warning, full: theme.danger, unknown: theme.inkFaint }[band];
}

/** The number of a site, the same on its pin and in the list, in the colour of its band. */
export function PinNumber({ number, band, size = 32 }: { number: number; band: FreeSpaceBand; size?: number }) {
  const theme = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: radius.pill, backgroundColor: bandColor(theme, band), alignItems: 'center', justifyContent: 'center' }}>
      <NativeText style={{ fontFamily: fonts.bold, fontSize: size * 0.44, color: theme.surface }}>{number}</NativeText>
    </View>
  );
}

/**
 * An approximate map of the sites around the driver: the driver in the middle, rings of equal distance, and each
 * site as a numbered pin in the colour of its free-space band. A tap on a pin chooses the site.
 */
export function NearbyMap({ point, sites, onSelect }: { point: GeoPoint; sites: readonly NearbySite[]; onSelect: (site: NearbySite) => void }) {
  const theme = useTheme();
  const label = labeller(useLanguage());
  const longitudeScale = Math.cos(point.latitude * Math.PI / 180);
  const offsets = sites.map(site => ({
    x: (site.centre.longitude - point.longitude) * longitudeScale,
    y: site.centre.latitude - point.latitude,
  }));
  const extent = Math.max(0.001, ...offsets.flatMap(offset => [Math.abs(offset.x), Math.abs(offset.y) * ASPECT]));
  return (
    <View style={{ gap: space.sm }}>
      <View accessible={false} style={{ aspectRatio: ASPECT, backgroundColor: theme.sunken, borderRadius: radius.panel, overflow: 'hidden', direction: 'ltr' }}>
        {RINGS.map(ring => {
          const diameter = 2 * REACH * ring;
          return (
            <View key={ring} style={{
              position: 'absolute', left: `${50 - diameter / 2}%`, top: `${50 - (diameter * ASPECT) / 2}%`, width: `${diameter}%`, aspectRatio: 1,
              borderRadius: radius.pill, borderWidth: 1, borderColor: theme.line,
            }} />
          );
        })}
        <View style={{ position: 'absolute', left: '50%', top: '50%', marginLeft: -14, marginTop: -14, width: 28, height: 28, borderRadius: radius.pill, backgroundColor: theme.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 12, height: 12, borderRadius: radius.pill, backgroundColor: theme.ink, borderWidth: 2, borderColor: theme.surface }} />
        </View>
        {offsets.map((offset, index) => {
          const site = sites[index];
          if (!site) return null;
          return (
            <Pressable
              key={site.siteId}
              accessibilityRole="button"
              accessibilityLabel={site.label}
              hitSlop={8}
              onPress={() => onSelect(site)}
              style={{
                position: 'absolute', left: `${50 + REACH * offset.x / extent}%`, top: `${50 - REACH * ASPECT * offset.y / extent}%`,
                marginLeft: -14, marginTop: -14, width: 28, height: 28, borderRadius: radius.pill,
                backgroundColor: bandColor(theme, site.band), borderWidth: 2, borderColor: theme.surface, alignItems: 'center', justifyContent: 'center',
              }}
            >
              <NativeText style={{ fontFamily: fonts.bold, fontSize: 13, color: theme.surface }}>{index + 1}</NativeText>
            </Pressable>
          );
        })}
      </View>
      <Text variant="caption" tone="faint">{label('Approximate positions. The dark dot in the middle is you.', 'مواقع تقريبية. النقطة الداكنة في المنتصف موقعك.')}</Text>
    </View>
  );
}
