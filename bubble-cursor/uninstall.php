<?php
/**
 * Runs when the plugin is deleted from the WordPress admin.
 * Removes the stored options so nothing is left behind (every site on
 * multisite, plus the network-level option).
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

// Another copy of the plugin (a leftover folder, a manual re-upload) shares this option. Deleting one copy must not
// wipe the settings of the copy that stays, so cleanup only runs when no other copy is installed.
// This copy is recognised by its own location, not by WP_UNINSTALL_PLUGIN: a bulk delete uninstalls several plugins
// in one request and that constant keeps the name of the first one. A listed copy whose files are already gone (the
// plugin list is cached during a bulk delete) does not count.
if ( function_exists( 'get_plugins' ) || ( defined( 'ABSPATH' ) && file_exists( ABSPATH . 'wp-admin/includes/plugin.php' ) && ( include_once ABSPATH . 'wp-admin/includes/plugin.php' ) ) ) {
	$bubble_cursor_self = realpath( __DIR__ . '/bubble-cursor.php' );
	foreach ( array_keys( (array) get_plugins() ) as $bubble_cursor_copy_file ) {
		if ( 'bubble-cursor.php' !== basename( $bubble_cursor_copy_file ) ) {
			continue;
		}
		if ( defined( 'WP_PLUGIN_DIR' ) ) {
			$bubble_cursor_copy_path = realpath( WP_PLUGIN_DIR . '/' . $bubble_cursor_copy_file );
			if ( $bubble_cursor_copy_path && $bubble_cursor_copy_path !== $bubble_cursor_self ) {
				return;
			}
		} elseif ( WP_UNINSTALL_PLUGIN !== $bubble_cursor_copy_file ) {
			return;
		}
	}
}

if ( is_multisite() ) {
	$bubble_cursor_site_ids = get_sites(
		array(
			'fields' => 'ids',
			'number' => 0,
		)
	);
	foreach ( $bubble_cursor_site_ids as $bubble_cursor_site_id ) {
		delete_blog_option( $bubble_cursor_site_id, 'bubble_cursor_options' );
	}
	delete_site_option( 'bubble_cursor_options' );
} else {
	delete_option( 'bubble_cursor_options' );
}
