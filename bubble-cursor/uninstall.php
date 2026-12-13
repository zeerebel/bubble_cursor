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
if ( function_exists( 'get_plugins' ) || ( defined( 'ABSPATH' ) && file_exists( ABSPATH . 'wp-admin/includes/plugin.php' ) && ! function_exists( 'get_plugins' ) && ( include_once ABSPATH . 'wp-admin/includes/plugin.php' ) ) ) {
	foreach ( array_keys( (array) get_plugins() ) as $bubble_cursor_copy_file ) {
		if ( 'bubble-cursor.php' === basename( $bubble_cursor_copy_file ) && $bubble_cursor_copy_file !== WP_UNINSTALL_PLUGIN ) {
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
