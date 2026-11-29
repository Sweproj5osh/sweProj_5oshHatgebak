import { Text, View } from 'react-native';
import type { GeoPoint, NearbySite } from '@5osh-hatgebak/shared-client/map/driver-map-api';
import type { Language } from '../../registry';

const bandColors = { free: '#17644b', few: '#8b5800', full: '#a13838', unknown: '#52605a' };

export function NearbyMap({ point, sites, language }: {
  point: GeoPoint;
  sites: readonly NearbySite[];
  language: Language;
}) {
  const longitudeScale = Math.cos(point.latitude * Math.PI / 180);
  const offsets = sites.map(site => ({
    x: (site.centre.longitude - point.longitude) * longitudeScale,
    y: site.centre.latitude - point.latitude,
  }));
  const extent = Math.max(0.001, ...offsets.flatMap(offset => [Math.abs(offset.x), Math.abs(offset.y)]));
  return <View>
    <Text>{language === 'ar' ? 'خريطة تقريبية · النقطة الزرقاء موقعك' : 'Approximate map · Blue dot marks your location'}</Text>
    <View accessible={false} style={{ aspectRatio: 1, backgroundColor: '#edf2ef', borderRadius: 10, direction: 'ltr' }}>
      <View style={{ position: 'absolute', left: '50%', top: '50%', marginLeft: -5, marginTop: -5, width: 10, height: 10, borderRadius: 5, backgroundColor: '#155aac' }} />
      {offsets.map((offset, index) => {
        const site = sites[index];
        if (!site) return null;
        return <Text key={site.siteId} style={{
          position: 'absolute', left: `${50 + 43 * offset.x / extent}%`, top: `${50 - 43 * offset.y / extent}%`,
          marginLeft: -10, marginTop: -10, minWidth: 20, minHeight: 20, borderRadius: 10,
          overflow: 'hidden', textAlign: 'center', color: 'white', backgroundColor: bandColors[site.band],
        }}>{index + 1}</Text>;
      })}
    </View>
  </View>;
}
