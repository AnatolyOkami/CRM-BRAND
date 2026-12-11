<?php
/**
 * Plugin Name: Brand CRM leads
 * Description: Sends every request from the site forms (Contact Form 7, Elementor Pro, WPForms, Ninja Forms, Gravity Forms) to the CRM as a new lead, together with the files the visitor attached (logos, photos, PDF). The form keeps working and keeps sending its e-mail as before.
 * Version: 1.0.0
 *
 * Install: copy this file to wp-content/mu-plugins/ (or wp-content/plugins/brand-crm-leads/ and activate it), then add to wp-config.php:
 *   define( 'BRAND_CRM_LEAD_URL', 'https://api.<domain>/hook/lead?code=...&key=...' );
 * The link holds a secret: keep it in wp-config.php only, never in the theme, the page or a chat.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

const BRAND_CRM_UTM_KEYS = array( 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content' );

// The limits of the CRM (the server checks them again): at most 10 files, 20 MB each, 60 MB in all.
const BRAND_CRM_MAX_FILES       = 10;
const BRAND_CRM_MAX_FILE_BYTES  = 20 * 1024 * 1024;
const BRAND_CRM_MAX_TOTAL_BYTES = 60 * 1024 * 1024;
// Only the folders where the form plugins keep the files of visitors are ever read: a link typed into a text field
// of a form can never make the plugin send another file of the site to the CRM.
const BRAND_CRM_UPLOAD_DIRS = array( 'wpforms', 'elementor', 'gravity_forms', 'ninja-forms' );

/** Remembers the UTM labels of the first page of the visit, so they can be sent when the form is sent on another page. */
add_action(
	'init',
	function () {
		if ( headers_sent() || is_admin() || wp_doing_ajax() ) {
			return;
		}
		foreach ( BRAND_CRM_UTM_KEYS as $key ) {
			if ( isset( $_GET[ $key ] ) && is_string( $_GET[ $key ] ) && '' !== $_GET[ $key ] ) {
				// phpcs:ignore WordPress.Security.NonceVerification.Recommended
				setcookie( 'brand_crm_' . $key, substr( sanitize_text_field( wp_unslash( $_GET[ $key ] ) ), 0, 200 ), time() + 30 * DAY_IN_SECONDS, COOKIEPATH ? COOKIEPATH : '/', COOKIE_DOMAIN, is_ssl(), true );
			}
		}
	}
);

/** Flattens the values of a form to short texts: a list becomes "a, b", anything else that is not text is dropped. */
function brand_crm_flatten( $value ) {
	if ( is_array( $value ) ) {
		$parts = array();
		foreach ( $value as $item ) {
			$flat = brand_crm_flatten( $item );
			if ( '' !== $flat ) {
				$parts[] = $flat;
			}
		}
		return implode( ', ', $parts );
	}
	return is_scalar( $value ) ? trim( (string) $value ) : '';
}

/** Whether a text looks like a phone number: 7 to 15 digits and nothing but the usual signs around them. */
function brand_crm_is_phone( $value ) {
	$digits = preg_replace( '/\D+/', '', $value );
	return preg_match( '/^[0-9+()\s.\-]{6,}$/', $value ) && strlen( $digits ) >= 7 && strlen( $digits ) <= 15;
}

/** The real path of a file the visitor uploaded, or null when it is not a file of the folders of the form plugins. */
function brand_crm_safe_path( $path, $allow_temp = false ) {
	$real = realpath( (string) $path );
	if ( false === $real || ! is_file( $real ) ) {
		return null;
	}
	if ( $allow_temp ) {
		return $real; // a file of Contact Form 7 that was uploaded a moment ago: the plugin itself gave the path
	}
	$uploads = wp_get_upload_dir();
	$base    = realpath( $uploads['basedir'] );
	if ( false === $base ) {
		return null;
	}
	foreach ( BRAND_CRM_UPLOAD_DIRS as $dir ) {
		if ( 0 === strpos( $real, $base . DIRECTORY_SEPARATOR . $dir . DIRECTORY_SEPARATOR ) ) {
			return $real;
		}
	}
	return null;
}

/** The files that a text of a form points to by address (WPForms, Gravity Forms, Ninja Forms, Elementor keep the address of the file). */
function brand_crm_files_of_text( $text ) {
	$uploads = wp_get_upload_dir();
	$base    = preg_replace( '#^https?:#', '', rtrim( $uploads['baseurl'], '/' ) ) . '/';
	$found   = array();
	$text    = str_replace( '\\/', '/', $text ); // Gravity Forms keeps several files as JSON, where a slash is written \/
	if ( ! preg_match_all( '#https?://[^\s,"\'\[\]<>]+#', $text, $matches ) ) {
		return $found;
	}
	foreach ( $matches[0] as $url ) {
		$url = preg_replace( '#^https?:#', '', strtok( $url, '?' ) );
		if ( 0 !== strpos( $url, $base ) ) {
			continue;
		}
		$path = brand_crm_safe_path( $uploads['basedir'] . '/' . rawurldecode( substr( $url, strlen( $base ) ) ) );
		if ( null !== $path ) {
			$found[] = $path;
		}
	}
	return $found;
}

/** The name and the type of a file for the request to the CRM. */
function brand_crm_file_part( $path ) {
	$type = wp_check_filetype( $path );
	return array(
		'path' => $path,
		'name' => basename( $path ),
		'type' => ! empty( $type['type'] ) ? $type['type'] : 'application/octet-stream',
		'size' => (int) filesize( $path ),
	);
}

/** Builds a multipart body: the text fields and the files. */
function brand_crm_multipart( array $fields, array $files, $boundary ) {
	$clean = function ( $value ) {
		return str_replace( array( '"', "\r", "\n" ), array( '%22', '', '' ), (string) $value );
	};
	$body = '';
	foreach ( $fields as $key => $value ) {
		$body .= "--{$boundary}\r\nContent-Disposition: form-data; name=\"" . $clean( $key ) . "\"\r\n\r\n{$value}\r\n";
	}
	foreach ( $files as $file ) {
		$content = file_get_contents( $file['path'] );
		if ( false === $content ) {
			continue;
		}
		$body .= "--{$boundary}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"" . $clean( $file['name'] ) . "\"\r\nContent-Type: {$file['type']}\r\n\r\n{$content}\r\n";
	}
	return $body . "--{$boundary}--\r\n";
}

/**
 * Sends one request to the CRM. $fields is a list "field name => value" of the form. Never throws: a failure of the CRM
 * must not break the form of the visitor (the e-mail of the form is still sent). The same submission id is used for the
 * second try, so a request that reached the CRM twice is still one lead. $own_files are the files that the form plugin
 * itself handed over (a list of array( 'path' => ..., 'temp' => bool )), $file_keys the names of their fields; the files that
 * other fields point to by address are found here.
 */
function brand_crm_send_lead( array $fields, $form_label = '', array $own_files = array(), array $file_keys = array() ) {
	if ( ! defined( 'BRAND_CRM_LEAD_URL' ) || '' === BRAND_CRM_LEAD_URL ) {
		return;
	}

	$payload = array();
	$name    = '';
	$phone   = '';
	$email   = '';
	$message = '';
	$paths = array();
	foreach ( $own_files as $own ) {
		$safe = brand_crm_safe_path( $own['path'], ! empty( $own['temp'] ) );
		if ( null !== $safe ) {
			$paths[ $safe ] = true;
		}
	}
	foreach ( $fields as $key => $raw ) {
		$key   = (string) $key;
		$value = brand_crm_flatten( $raw );
		if ( '' === $value || 0 === strpos( $key, '_' ) || preg_match( '/captcha|nonce|password|token/i', $key ) ) {
			continue;
		}
		// A field that holds the address of an uploaded file is a file, not a text for the manager
		$of_text = brand_crm_files_of_text( $value );
		if ( $of_text ) {
			foreach ( $of_text as $path ) {
				$paths[ $path ] = true;
			}
			continue;
		}
		if ( in_array( $key, $file_keys, true ) ) {
			continue;
		}
		$payload[ $key ] = $value;
		if ( '' === $phone && ( preg_match( '/phone|tel|mobile|whatsapp|тел/iu', $key ) || ( '' === $phone && brand_crm_is_phone( $value ) ) ) ) {
			$phone = $value;
		} elseif ( '' === $email && ( preg_match( '/mail|почта/iu', $key ) || is_email( $value ) ) ) {
			$email = $value;
		} elseif ( '' === $name && preg_match( '/name|имя|fio|фио/iu', $key ) ) {
			$name = $value;
		} elseif ( '' === $message && preg_match( '/message|comment|text|descr|question|сообщ|коммент|вопрос/iu', $key ) ) {
			$message = $value;
		}
	}
	if ( '' === $phone && '' === $email ) {
		return; // nobody to call back: not a request
	}

	$payload['name']          = $name;
	$payload['phone']         = $phone;
	$payload['email']         = $email;
	$payload['message']       = $message;
	$payload['page_url']      = isset( $_SERVER['HTTP_REFERER'] ) ? esc_url_raw( wp_unslash( $_SERVER['HTTP_REFERER'] ) ) : '';
	$payload['form_name']     = $form_label;
	$payload['submission_id'] = wp_generate_uuid4();
	foreach ( BRAND_CRM_UTM_KEYS as $key ) {
		if ( empty( $payload[ $key ] ) && ! empty( $_COOKIE[ 'brand_crm_' . $key ] ) ) {
			$payload[ $key ] = substr( sanitize_text_field( wp_unslash( $_COOKIE[ 'brand_crm_' . $key ] ) ), 0, 200 );
		}
	}
	// The files go with the lead within the limits of the CRM; what does not fit is named in the text for the manager
	$files    = array();
	$skipped  = array();
	$total    = 0;
	foreach ( array_keys( $paths ) as $path ) {
		$part = brand_crm_file_part( $path );
		if ( $part['size'] <= 0 ) {
			continue;
		}
		if ( count( $files ) >= BRAND_CRM_MAX_FILES || $part['size'] > BRAND_CRM_MAX_FILE_BYTES || $total + $part['size'] > BRAND_CRM_MAX_TOTAL_BYTES ) {
			$skipped[] = $part['name'];
			continue;
		}
		$total  += $part['size'];
		$files[] = $part;
	}
	if ( $skipped ) {
		$payload['Файлы не переданы (слишком большие или их слишком много)'] = implode( ', ', $skipped );
	}
	$payload = array_filter( $payload, 'strlen' );

	$boundary = 'brandcrm' . wp_generate_password( 24, false );
	$headers  = array( 'Content-Type' => 'multipart/form-data; boundary=' . $boundary );
	$body     = brand_crm_multipart( $payload, $files, $boundary );
	// Two tries with the files; if the CRM refuses them, one more try without them: the request itself must not be lost
	for ( $attempt = 1; $attempt <= 3; $attempt++ ) {
		if ( 3 === $attempt && $files ) {
			$payload['Файлы не переданы (ошибка передачи)'] = implode( ', ', wp_list_pluck( $files, 'name' ) );
			$body = brand_crm_multipart( $payload, array(), $boundary );
		} elseif ( 3 === $attempt ) {
			break;
		}
		$response = wp_remote_post(
			BRAND_CRM_LEAD_URL,
			array(
				'timeout' => $files ? 40 : 8,
				'headers' => $headers,
				'body'    => $body,
			)
		);
		if ( ! is_wp_error( $response ) && wp_remote_retrieve_response_code( $response ) < 300 ) {
			return;
		}
	}
	// The link is not written to the log: it holds a secret.
	error_log( 'Brand CRM leads: the request was not delivered to the CRM' ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
}

// Contact Form 7
add_action(
	'wpcf7_mail_sent',
	function ( $contact_form ) {
		$submission = class_exists( 'WPCF7_Submission' ) ? WPCF7_Submission::get_instance() : null;
		if ( ! $submission ) {
			return;
		}
		$files = array();
		$keys  = array();
		foreach ( (array) $submission->uploaded_files() as $field => $paths ) {
			$keys[] = (string) $field;
			foreach ( (array) $paths as $path ) {
				$files[] = array(
					'path' => $path,
					'temp' => true,
				);
			}
		}
		brand_crm_send_lead( (array) $submission->get_posted_data(), $contact_form->title(), $files, $keys );
	}
);

// Elementor Pro forms
add_action(
	'elementor_pro/forms/new_record',
	function ( $record ) {
		$fields = array();
		foreach ( (array) $record->get( 'fields' ) as $id => $field ) {
			$fields[ $id ] = isset( $field['value'] ) ? $field['value'] : '';
		}
		$files = array();
		$keys  = array();
		foreach ( (array) $record->get( 'files' ) as $id => $uploaded ) {
			$keys[] = (string) $id;
			foreach ( isset( $uploaded['path'] ) ? (array) $uploaded['path'] : array() as $path ) {
				$files[] = array( 'path' => $path );
			}
		}
		$form = $record->get( 'form_settings' );
		brand_crm_send_lead( $fields, isset( $form['form_name'] ) ? (string) $form['form_name'] : '', $files, $keys );
	}
);

// WPForms
add_action(
	'wpforms_process_complete',
	function ( $fields, $entry, $form_data ) {
		$flat = array();
		foreach ( (array) $fields as $field ) {
			if ( ! empty( $field['name'] ) ) {
				$flat[ $field['name'] ] = isset( $field['value'] ) ? $field['value'] : '';
			}
		}
		brand_crm_send_lead( $flat, isset( $form_data['settings']['form_title'] ) ? (string) $form_data['settings']['form_title'] : '' );
	},
	10,
	3
);

// Ninja Forms
add_action(
	'ninja_forms_after_submission',
	function ( $form_data ) {
		$flat = array();
		foreach ( isset( $form_data['fields'] ) ? (array) $form_data['fields'] : array() as $field ) {
			$flat[ ! empty( $field['key'] ) ? $field['key'] : ( isset( $field['label'] ) ? $field['label'] : '' ) ] = isset( $field['value'] ) ? $field['value'] : '';
		}
		brand_crm_send_lead( $flat, isset( $form_data['settings']['title'] ) ? (string) $form_data['settings']['title'] : '' );
	}
);

// Gravity Forms
add_action(
	'gform_after_submission',
	function ( $entry, $form ) {
		$flat = array();
		foreach ( (array) $form['fields'] as $field ) {
			$flat[ $field->label ] = isset( $entry[ (string) $field->id ] ) ? $entry[ (string) $field->id ] : '';
		}
		brand_crm_send_lead( $flat, isset( $form['title'] ) ? (string) $form['title'] : '' );
	},
	10,
	2
);
