import { createElement } from 'react';
import { StyleSheet, Text, type StyleProp, type TextStyle } from 'react-native';
// The real component, by its own path so the web alias in metro.config.js
// (which only matches the public name) does not send this back here.
import FontIcons from '@expo/vector-icons/build/MaterialCommunityIcons';

import PATHS from './iconPaths.json';

interface Props {
  name: string;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

const paths = PATHS as Record<string, string>;

/**
 * MaterialCommunityIcons on the web, drawn as SVG (`scripts/web-icons.js`):
 * a browser blocking pages' fonts drew every icon as a box with its code.
 * The same box as the font's (`size` square), the icon in `color`. A name not
 * in the list falls back to the font.
 */
function MaterialCommunityIcons({ name, size = 12, color = 'black', style, accessibilityLabel }: Props) {
  const d = paths[name];
  if (!d) {
    return <FontIcons name={name as never} size={size} color={color} style={style} />;
  }
  const flat = StyleSheet.flatten(style) ?? {};
  return (
    <Text
      style={[{ width: size, height: size, lineHeight: size }, styles.box, style]}
      accessibilityLabel={accessibilityLabel}
    >
      {createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          style: { display: 'block' },
          'aria-hidden': accessibilityLabel ? undefined : true,
        },
        createElement('path', { d, fill: (flat.color as string | undefined) ?? color }),
      )}
    </Text>
  );
}

MaterialCommunityIcons.glyphMap = FontIcons.glyphMap;

export default MaterialCommunityIcons;

const styles = StyleSheet.create({
  box: { display: 'flex', alignItems: 'center', justifyContent: 'center' },
});
