#!/usr/bin/env ruby
# frozen_string_literal: true

require 'fileutils'
require 'xcodeproj'

mobile_dir = File.expand_path(ARGV[0] || Dir.pwd)
bundle_id = (ENV['BUNDLE_ID'] || 'com.jubaodesk.mobile').strip
version_name = (ENV['VERSION_NAME'] || '1.8.8').strip
build_number = (ENV['BUILD_NUMBER'] || ENV['GITHUB_RUN_NUMBER'] || '180').strip
team_id = (ENV['TEAM_ID'] || '').strip
ext_pp_name = (ENV['EXT_PP_NAME'] || '').strip
app_group = "group.#{bundle_id}"
ext_bundle_id = "#{bundle_id}.BroadcastUpload"

src_ext_dir = File.join(mobile_dir, 'ios-extension', 'BroadcastUpload')
ios_app_root = File.join(mobile_dir, 'ios', 'App')
dst_ext_dir = File.join(ios_app_root, 'BroadcastUpload')
xcodeproj_path = File.join(ios_app_root, 'App.xcodeproj')

abort("Missing extension template directory: #{src_ext_dir}") unless Dir.exist?(src_ext_dir)
abort("Missing Xcode project: #{xcodeproj_path}") unless Dir.exist?(xcodeproj_path)

# 1. Copy BroadcastUpload source files into mobile/ios/App/BroadcastUpload/
FileUtils.rm_rf(dst_ext_dir)
FileUtils.cp_r(src_ext_dir, dst_ext_dir)

ext_entitlements_path = File.join(dst_ext_dir, 'BroadcastUpload.entitlements')
if File.exist?(ext_entitlements_path)
  ent_xml = File.read(ext_entitlements_path)
  ent_xml = ent_xml.gsub(/group\.[^<]+/, app_group)
  File.write(ext_entitlements_path, ent_xml)
end

# 2. Ensure main App target has matching App Group entitlements
app_entitlements_path = File.join(ios_app_root, 'App', 'App.entitlements')
File.write(app_entitlements_path, <<~XML)
  <?xml version="1.0" encoding="UTF-8"?>
  <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
  <plist version="1.0">
  <dict>
  \t<key>com.apple.security.application-groups</key>
  \t<array>
  \t\t<string>#{app_group}</string>
  \t</array>
  </dict>
  </plist>
XML

project = Xcodeproj::Project.open(xcodeproj_path)
app_target = project.targets.find { |t| t.name == 'App' }
abort("Could not find main 'App' target in #{xcodeproj_path}") unless app_target

# Attach App.entitlements ONLY to main App target (never touch Pods targets)
app_group_ref = project.main_group.find_subpath('App', false)
if app_group_ref && !app_group_ref.files.any? { |f| f.path == 'App.entitlements' }
  app_group_ref.new_file('App.entitlements')
end
app_target.build_configurations.each do |cfg|
  cfg.build_settings['CODE_SIGN_ENTITLEMENTS'] = 'App/App.entitlements'
end

# 3. Create or update BroadcastUpload App Extension target
ext_target = project.targets.find { |t| t.name == 'BroadcastUpload' }
unless ext_target
  ext_target = project.new_target(:app_extension, 'BroadcastUpload', :ios, '14.0')
end

ext_group = project.main_group.find_subpath('BroadcastUpload', true)
ext_group.set_source_tree('<group>')
ext_group.set_path('BroadcastUpload')

sample_ref = ext_group.files.find { |f| f.path == 'SampleHandler.swift' } || ext_group.new_file('SampleHandler.swift')
ext_group.files.find { |f| f.path == 'Info.plist' } || ext_group.new_file('Info.plist')
ext_group.files.find { |f| f.path == 'BroadcastUpload.entitlements' } || ext_group.new_file('BroadcastUpload.entitlements')

unless ext_target.source_build_phase.files_references.include?(sample_ref)
  ext_target.source_build_phase.add_file_reference(sample_ref)
end

# Link ReplayKit system framework
unless ext_target.frameworks_build_phase.files_references.any? { |f| f.path&.include?('ReplayKit.framework') }
  replaykit_ref = project.frameworks_group.new_file('System/Library/Frameworks/ReplayKit.framework', :sdk_root)
  ext_target.frameworks_build_phase.add_file_reference(replaykit_ref, true)
end

ext_target.build_configurations.each do |cfg|
  bs = cfg.build_settings
  bs['PRODUCT_NAME'] = '$(TARGET_NAME)'
  bs['PRODUCT_BUNDLE_IDENTIFIER'] = ext_bundle_id
  bs['INFOPLIST_FILE'] = 'BroadcastUpload/Info.plist'
  bs['CODE_SIGN_ENTITLEMENTS'] = 'BroadcastUpload/BroadcastUpload.entitlements'
  bs['IPHONEOS_DEPLOYMENT_TARGET'] = '14.0'
  bs['SWIFT_VERSION'] = '5.0'
  bs['MARKETING_VERSION'] = version_name
  bs['CURRENT_PROJECT_VERSION'] = build_number
  bs['SKIP_INSTALL'] = 'YES'
  bs['TARGETED_DEVICE_FAMILY'] = '1,2'
  bs['ALWAYS_EMBED_SWIFT_STANDARD_LIBRARIES'] = 'NO'
  bs['APPLICATION_EXTENSION_API_ONLY'] = 'YES'

  if !team_id.empty? && !ext_pp_name.empty?
    bs['CODE_SIGN_STYLE'] = 'Manual'
    bs['DEVELOPMENT_TEAM'] = team_id
    bs['CODE_SIGN_IDENTITY[sdk=iphoneos*]'] = 'Apple Distribution'
    bs['PROVISIONING_PROFILE_SPECIFIER'] = ext_pp_name
  else
    bs['CODE_SIGN_STYLE'] = 'Automatic'
    bs['CODE_SIGNING_ALLOWED'] = 'NO'
  end
end

# 4. Embed BroadcastUpload.appex into main App target (PlugIns subfolder = '13')
unless app_target.dependencies.any? { |d| d.target == ext_target }
  app_target.add_dependency(ext_target)
end

embed_phase = app_target.copy_files_build_phases.find { |p| p.name == 'Embed App Extensions' }
unless embed_phase
  embed_phase = app_target.new_copy_files_build_phase('Embed App Extensions')
  embed_phase.dst_subfolder_spec = '13'
  embed_phase.dst_path = ''
end

unless embed_phase.files_references.include?(ext_target.product_reference)
  build_file = embed_phase.add_file_reference(ext_target.product_reference)
  build_file.settings = { 'ATTRIBUTES' => ['RemoveHeadersOnCopy'] }
end

project.save
puts "Mounted BroadcastUpload extension (#{ext_bundle_id}, appGroup=#{app_group}) into #{xcodeproj_path}"
