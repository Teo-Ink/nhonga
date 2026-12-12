import { useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
} from 'react-native';
import { photoUri, useDataSaver } from '@/lib/data-saver';
import { brand, radius, shadow, space } from '@/lib/theme';
import { t } from '@/lib/i18n';

export interface GalleryImage {
  url: string;
  alt?: string | null;
}

// A swipeable product image gallery: full-width paging with a counter and a
// tappable thumbnail strip (tap a thumb to jump to that image). Falls back to a
// single image (no controls) when there's only one.
// `flush`: edge to edge and square, with no rounded frame (the listing page,
// as in the large marketplace apps).
export function ImageGallery({
  images,
  flush = false,
}: {
  images: GalleryImage[];
  flush?: boolean;
}) {
  const saver = useDataSaver();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width > 0) setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  };

  const goTo = (i: number) => {
    setIndex(i);
    if (width > 0) scrollRef.current?.scrollTo({ x: i * width, animated: true });
  };

  const many = images.length > 1;

  return (
    <View onLayout={onLayout}>
      <View style={[styles.box, flush && styles.boxFlush]}>
        {width > 0 ? (
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onScroll}
            scrollEventThrottle={16}
            style={styles.scroll}
          >
            {images.map((img, i) => {
              const uri = photoUri(img.url, 'full', saver) ?? undefined;
              // Same box for every picture: shown whole (contain) over a
              // blurred copy of itself, so any shape fits with nothing cut.
              return (
                <View key={i} style={{ width, height: '100%' }}>
                  <Image
                    source={{ uri }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    blurRadius={18}
                    accessible={false}
                  />
                  <Image
                    source={{ uri }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="contain"
                    accessibilityLabel={img.alt ?? undefined}
                  />
                </View>
              );
            })}
          </ScrollView>
        ) : null}
        {many ? (
          <View style={styles.counter}>
            <Text style={styles.counterText}>
              {index + 1}/{images.length}
            </Text>
          </View>
        ) : null}
      </View>
      {many ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.thumbs, flush && styles.thumbsFlush]}
        >
          {images.map((img, i) => (
            <Pressable
              key={i}
              onPress={() => goTo(i)}
              style={[styles.thumb, i === index && styles.thumbOn]}
              accessibilityRole="button"
              accessibilityLabel={t('Ver imagem {n}', { n: i + 1 })}
            >
              <Image
                source={{ uri: photoUri(img.url, 'full', saver) ?? undefined }}
                style={styles.thumbImg}
                resizeMode="cover"
              />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    aspectRatio: 4 / 3,
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: brand.surfaceSunken,
    ...shadow.md,
  },
  boxFlush: { aspectRatio: 1, borderRadius: 0, boxShadow: 'none' },
  thumbsFlush: { paddingHorizontal: space.md, backgroundColor: brand.white },
  scroll: { flex: 1 },
  counter: {
    position: 'absolute',
    bottom: space.sm,
    right: space.sm,
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: radius.md,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  counterText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  thumbs: { gap: space.sm, paddingVertical: space.sm, paddingRight: space.sm },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  thumbOn: { borderColor: brand.primary },
  thumbImg: { width: '100%', height: '100%' },
});
