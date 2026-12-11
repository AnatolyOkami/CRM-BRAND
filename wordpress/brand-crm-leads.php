<?php
/**
 * Plugin Name: Brand CRM leads
 * Description: Sends every request from the site forms (Contact Form 7, Elementor Pro, WPForms, Ninja Forms, Gravity Forms) to the CRM as a new lead. The form keeps working and keeps sending its e-mail as before.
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

/**
 * Sends one request to the CRM. $fields is a list "field name => value" of the form. Never throws: a failure of the CRM
 * must not break the form of the visitor (the e-mail of the form is still sent). The same submission id is used for the
 * second try, so a request that reached the CRM twice is still one lead.
 */
function brand_crm_send_lead( array $fields, $form_label = '' ) {
	if ( ! defined( 'BRAND_CRM_LEAD_URL' ) || '' === BRAND_CRM_LEAD_URL ) {
		return;
	}

	$payload = array();
	$name    = '';
	$phone   = '';
	$email   = '';
	$message = '';
	foreach ( $fields as $key => $raw ) {
		$key   = (string) $key;
		$value = brand_crm_flatten( $raw );
		if ( '' === $value || 0 === strpos( $key, '_' ) || preg_match( '/captcha|nonce|password|token/i', $key ) ) {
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
	$payload = array_filter( $payload, 'strlen' );

	for ( $attempt = 1; $attempt <= 2; $attempt++ ) {
		$response = wp_remote_post(
			BRAND_CRM_LEAD_URL,
			array(
				'timeout' => 8,
				'body'    => $payload,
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
		if ( $submission ) {
			brand_crm_send_lead( (array) $submission->get_posted_data(), $contact_form->title() );
		}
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
		$form = $record->get( 'form_settings' );
		brand_crm_send_lead( $fields, isset( $form['form_name'] ) ? (string) $form['form_name'] : '' );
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
