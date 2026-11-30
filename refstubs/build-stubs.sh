#!/usr/bin/env bash
# Builds the three reference-stub assemblies into refstubs/bin.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/bin"
mkdir -p "$out"

make_proj() {
  local name="$1" define="$2" refs="$3"
  local dir="$here/obj/$name"
  mkdir -p "$dir"
  cat > "$dir/$name.csproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <AssemblyName>$name</AssemblyName>
    <AssemblyVersion>12.0.0.0</AssemblyVersion>
    <FileVersion>12.0.0.0</FileVersion>
    <DefineConstants>\$(DefineConstants);$define</DefineConstants>
    <Nullable>enable</Nullable>
    <GenerateDocumentationFile>false</GenerateDocumentationFile>
    <OutputPath>$out/</OutputPath>
    <AppendTargetFrameworkToOutputPath>false</AppendTargetFrameworkToOutputPath>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="$here/Stubs.cs" />
    <FrameworkReference Include="Microsoft.AspNetCore.App" />
$refs
  </ItemGroup>
</Project>
EOF
  dotnet build "$dir/$name.csproj" -c Release -nologo -v q
}

make_proj MediaBrowser.Model STUB_MODEL ""
make_proj MediaBrowser.Common STUB_COMMON "    <Reference Include=\"MediaBrowser.Model\"><HintPath>$out/MediaBrowser.Model.dll</HintPath></Reference>"
make_proj MediaBrowser.Controller STUB_CONTROLLER ""
ls -la "$out"/*.dll
